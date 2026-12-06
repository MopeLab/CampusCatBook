using Microsoft.EntityFrameworkCore;
using SkiaSharp;
using System.Buffers.Binary;

public static class Media
{
    internal static readonly Guid DefaultCoverId = new("00000000-0000-4000-8000-000000000000");
    const int MaxBytes = 10 * 1024 * 1024;
    static readonly SemaphoreSlim Worker = new(1);
    static readonly Dictionary<string, int> Sizes = new() { ["card"] = 480, ["share"] = 800, ["detail"] = 1800 };
    static string Folder(Storage store, Guid id) => Path.Combine(store.Root, id.ToString("N"));
    static string PathFor(Storage store, Guid id, string size) => Path.Combine(Folder(store, id), size + (size == "logo" ? ".png" : ".jpg"));
    public static bool LogoReady(Storage store, Guid id) => File.Exists(PathFor(store, id, "logo"));
    public static bool Ready(Storage store, Guid id) => Sizes.Keys.All(k => File.Exists(PathFor(store, id, k)));

    public static void Map(WebApplication app, RouteGroupBuilder admin)
    {
        admin.MapPost("/media", Upload).RequireRateLimiting("upload");
        admin.MapGet("/media/{id}/{size}", (Guid id, string size, Store db, Storage store, HttpContext ctx) => Read(id, size, db, store, ctx, true));
        app.MapGet("/api/v1/media/{id}/{size}", (Guid id, string size, Store db, Storage store, HttpContext ctx) => Read(id, size, db, store, ctx, false));
        app.MapGet("/api/v1/media/default-cover", () => DefaultCover());
    }

    static IResult DefaultCover() => Results.File(Path.Combine(AppContext.BaseDirectory, "Assets", "default-cover.jpg"), "image/jpeg");

    static async Task<IResult> Read(Guid id, string size, Store db, Storage store, HttpContext ctx, bool staff)
    {
        if (size == "logo")
        {
            if (staff && !ctx.User.IsInRole("Admin")) return Auth.Error(ctx, 403);
            if (!await db.Assets.AnyAsync(a => a.Id == id && a.Purpose == "logo" &&
               (staff || db.Set<Settings>().Any(s => s.LogoId == a.Id)))) return Auth.Error(ctx, 404);
            return LogoReady(store, id) ? Results.File(PathFor(store, id, "logo"), "image/png") : Auth.Error(ctx, 503);
        }
        if (!Sizes.ContainsKey(size)) return Auth.Error(ctx, 400, field: "size");
        if (!staff && id == DefaultCoverId) return DefaultCover();
        var allowed = await db.Assets.AnyAsync(a => a.Id == id && a.Purpose == "cat" &&
            (staff || db.Revisions.Any(r => r.Live && r.Photos.Any(p => p.AssetId == a.Id))));
        var path = PathFor(store, id, size);
        if (!allowed) return Auth.Error(ctx, 404);
        return File.Exists(path) ? Results.File(path, "image/jpeg") : Auth.Error(ctx, 503);
    }

    static async Task<IResult> Upload(Store db, Storage store, HttpContext ctx)
    {
        if (!ctx.Request.HasFormContentType) return Auth.Error(ctx, 400, field: "file");
        if (!await Worker.WaitAsync(0)) return Auth.Error(ctx, 429);
        var id = Guid.NewGuid();
        var temp = Folder(store, id) + ".tmp";
        try
        {
            var form = await ctx.Request.ReadFormAsync(ctx.RequestAborted);
            var purpose = form.ContainsKey("purpose") ? form["purpose"].ToString() : "cat";
            if (purpose == "logo" && !ctx.User.IsInRole("Admin")) return Auth.Error(ctx, 403);
            if (form.Files.Count != 1 || form.Files.GetFile("file") is not IFormFile file || file.Length == 0 ||
                purpose is not ("cat" or "logo")) return Auth.Error(ctx, 400, field: "file");
            if (file.Length > MaxBytes) return Auth.Error(ctx, 413);
            using var buffer = new MemoryStream((int)file.Length);
            await file.CopyToAsync(buffer, ctx.RequestAborted);
            Directory.CreateDirectory(temp);
            var asset = Encode(buffer.GetBuffer(), temp, id, Catalog.Actor(ctx), purpose);
            if (asset == null) return Auth.Error(ctx, 400, title: "请选择有效的单帧 JPEG、PNG 或 WebP 照片，最多 2400 万像素", field: "file");
            Directory.Move(temp, Folder(store, id));
            // Only completed directories are registered. An uncertain commit must never remove live files.
            db.Assets.Add(asset);
            await db.SaveChangesAsync();
            return Results.Created("/api/v1/admin/media/" + id + "/detail", new { id });
        }
        catch (InvalidDataException) { return Auth.Error(ctx, 400, field: "file"); }
        finally
        {
            Worker.Release();
            if (Directory.Exists(temp)) Directory.Delete(temp, true);
        }
    }

    // Some decoders expose only the first APNG frame.
    static bool StaticPng(ReadOnlySpan<byte> bytes)
    {
        bytes = bytes[8..];
        while (bytes.Length >= 12)
        {
            var length = BinaryPrimitives.ReadUInt32BigEndian(bytes);
            if (length > bytes.Length - 12 || bytes.Slice(4, 4).SequenceEqual("acTL"u8)) return false;
            if (bytes.Slice(4, 4).SequenceEqual("IEND"u8)) return true;
            bytes = bytes[(12 + (int)length)..];
        }
        return false;
    }

    static Asset? Encode(byte[] bytes, string folder, Guid id, Guid actor, string purpose)
    {
        using var data = SKData.CreateCopy(bytes);
        using var codec = SKCodec.Create(data);
        if (codec == null || codec.EncodedFormat is not (SKEncodedImageFormat.Jpeg or SKEncodedImageFormat.Png or SKEncodedImageFormat.Webp)
            || codec.FrameCount > 1 || (codec.EncodedFormat == SKEncodedImageFormat.Png && !StaticPng(bytes))) return null;
        int w = codec.Info.Width, h = codec.Info.Height;
        if (w < 1 || h < 1 || w > 32768 || h > 32768 || (long)w * h > 24_000_000) return null;
        using var source = new SKBitmap(w, h);
        if (codec.GetPixels(source.Info, source.GetPixels()) != SKCodecResult.Success) return null;
        using var image = SKImage.FromBitmap(source);
        int orientation = (int)codec.EncodedOrigin;
        bool swap = orientation >= 5;
        int width = swap ? h : w, height = swap ? w : h;
        long total = 0;
        foreach (var (size, limit) in purpose == "logo" ? new Dictionary<string, int> { ["logo"] = 480 } : Sizes)
        {
            float scale = Math.Min(1f, (float)limit / Math.Max(width, height));
            int x = Math.Max(1, (int)Math.Round(width * scale)), y = Math.Max(1, (int)Math.Round(height * scale));
            using var output = new SKBitmap(x, y);
            using var canvas = new SKCanvas(output);
            canvas.Clear(purpose == "logo" ? SKColors.Transparent : SKColors.White);
            canvas.Translate(x / 2f, y / 2f);
            canvas.Scale((float)x / width, (float)y / height);
            if (orientation is 2 or 5 or 7) canvas.Scale(-1, 1);
            if (orientation == 4) canvas.Scale(1, -1);
            canvas.RotateDegrees(orientation switch { 3 => 180, 5 or 6 => 90, 7 or 8 => -90, _ => 0 });
            canvas.DrawImage(image, -w / 2f, -h / 2f, new SKSamplingOptions(SKFilterMode.Linear));
            using var encoded = output.Encode(purpose == "logo" ? SKEncodedImageFormat.Png : SKEncodedImageFormat.Jpeg, 86);
            using var file = File.Create(Path.Combine(folder, size + (purpose == "logo" ? ".png" : ".jpg")));
            encoded.SaveTo(file);
            total += file.Length;
        }
        return new(id, actor, DateTime.UtcNow, purpose, width, height, total);
    }
}
