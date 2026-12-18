using Microsoft.EntityFrameworkCore;
using SkiaSharp;
using System.Buffers.Binary;
using System.Text.Json;

public static class Media
{
    static readonly Guid LegacyCoverId = new("00000000-0000-4000-8000-000000000000");
    static string BundledCover => Path.Combine(AppContext.BaseDirectory, "Assets", "default-cover.jpg");
    const int MaxBytes = 10 * 1024 * 1024;
    const int LogoSize = 256;
    internal const string AboutLogoPurpose = "about-logo";
    const string LogoCache = "private, max-age=86400, immutable";
    static readonly SemaphoreSlim Worker = new(1);
    static readonly Dictionary<string, int> Sizes = new() { ["card"] = 480, ["share"] = 800, ["detail"] = 1800 };
    static string FileName(string size) => size + (size == "logo" ? ".png" : ".jpg");
    static bool IsLogo(string purpose) => purpose is "logo" or AboutLogoPurpose;
    internal static Task<bool> LogoReady(IImageProvider provider, Guid id, CancellationToken ct) =>
        provider.Exists(id, FileName("logo"), ct);

    internal static async Task<bool> Ready(IImageProvider provider, Guid id, CancellationToken ct)
    {
        var variants = await Task.WhenAll(Sizes.Keys.Select(size => provider.Exists(id, FileName(size), ct)));
        return variants.All(exists => exists);
    }

    internal static string? SignedUrl(IImageProvider? provider, Guid id, string size, string cacheControl) =>
        provider?.SignedUrl(id, FileName(size), cacheControl);

    public static void Map(WebApplication app, RouteGroupBuilder admin)
    {
        app.MapPost("/api/v1/submissions/images", (Store db, Storage store, ImageStorage images, HttpContext ctx, Submissions.Pending pending) =>
            Upload(db, store, images, ctx, pending)).RequireRateLimiting("visitor-photo");
        admin.MapPost("/media", (Store db, Storage store, ImageStorage images, HttpContext ctx) => Upload(db, store, images, ctx)).RequireRateLimiting("upload");
        admin.MapGet("/media/{id}/{size}", (Guid id, string size, Store db, ImageStorage images, HttpContext ctx) =>
            Read(id, size, db, images, ctx, true));
        app.MapGet("/api/v1/media/{id}/{size}", (Guid id, string size, Store db, ImageStorage images, HttpContext ctx) =>
            Read(id, size, db, images, ctx, false));
        app.MapGet("/api/v1/media/{id}/{size}/link", (Guid id, string size, Store db, ImageStorage images, HttpContext ctx) =>
            Read(id, size, db, images, ctx, false, link: true));
        app.MapGet("/api/v1/media/default-cover", (Store db, ImageStorage images, HttpContext ctx) =>
            Read(LegacyCoverId, "detail", db, images, ctx, false));
        admin.MapGet("/image-settings", ImageSettings.Read).RequireAuthorization("owner");
        admin.MapPut("/image-settings", ImageSettings.Update).RequireAuthorization("owner");
    }

    static async Task<IResult> Read(Guid id, string size, Store db, ImageStorage images, HttpContext ctx, bool staff, bool link = false)
    {
        var ct = ctx.RequestAborted;
        var bundled = !staff && id == LegacyCoverId && Sizes.ContainsKey(size);
        if (size == "logo") return await ReadLogo(id, db, images.LocalStore, ctx, staff, link);
        if (size == "contact")
        {
            var actor = staff ? Catalog.Actor(ctx) : Guid.Empty;
            // Check references in PostgreSQL without loading every card for each image.
            var cards = new[] { new { body = new[] { new { imageId = id } } } };
            var home = JsonSerializer.Serialize(new { home = cards });
            var about = JsonSerializer.Serialize(new { about = cards });
            if (!await db.Assets.AnyAsync(a => a.Id == id && a.Purpose == "contact" &&
                ((staff && a.Author == actor) || db.Set<Settings>().Any(s => s.ContactImageId == id ||
                    (s.CardSections != null && (EF.Functions.JsonContains(s.CardSections, home) ||
                        EF.Functions.JsonContains(s.CardSections, about))))), ct))
                return Auth.Error(ctx, 404);
            if (link) return Results.Ok(new { url = $"/api/v1/media/{id}/contact" });
            return images.LocalStore.Read(id, "contact.jpg", "image/jpeg", "no-store", ctx);
        }
        if (!Sizes.ContainsKey(size)) return Auth.Error(ctx, 400, field: "size");
        if (!bundled && !await db.Assets.AnyAsync(a => a.Id == id && a.Purpose == "cat" &&
            (staff || db.Revisions.Any(r => r.Live && r.Photos.Any(p => p.AssetId == a.Id))), ct))
            return Auth.Error(ctx, 404);

        var settings = await db.Set<Settings>().AsNoTracking().SingleAsync(ct);
        var cache = ImageStorage.CacheControl(settings, staff);
        if (bundled)
        {
            if (link) return Results.Ok(new { url = $"/api/v1/media/{id}/{size}" });
            if (!File.Exists(BundledCover)) return Auth.Error(ctx, 503);
            ctx.Response.Headers.CacheControl = cache;
            return Results.File(BundledCover, "image/jpeg");
        }
        var provider = images.Select(settings.ImageProvider);
        if (provider == null) return Auth.Error(ctx, 503, "image_provider_unavailable", "图片存储暂不可用");
        if (link)
            return Results.Ok(new { url = SignedUrl(provider, id, size, cache) ?? $"/api/v1/media/{id}/{size}" });
        return provider.Read(id, FileName(size), "image/jpeg", cache, ctx);
    }

    static async Task<IResult> ReadLogo(Guid id, Store db, IImageProvider store, HttpContext ctx, bool staff, bool link)
    {
        var ct = ctx.RequestAborted;
        var logos = db.Assets.Where(a => a.Id == id && (a.Purpose == "logo" || a.Purpose == AboutLogoPurpose));
        if (!staff)
            logos = logos.Where(a => db.Set<Settings>().Any(s => s.LogoId == a.Id || s.AboutLogoId == a.Id));
        else if (!ctx.User.IsInRole("Admin"))
        {
            var actor = Catalog.Actor(ctx);
            logos = logos.Where(a => a.Purpose == AboutLogoPurpose &&
                (a.Author == actor || db.Set<Settings>().Any(s => s.AboutLogoId == a.Id)));
        }
        if (!await logos.AnyAsync(ct)) return Auth.Error(ctx, 404);
        if (!await LogoReady(store, id, ct)) return Auth.Error(ctx, 503);
        if (link)
        {
            ctx.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new { url = $"/api/v1/media/{id}/logo" });
        }
        if (!staff)
        {
            var tag = new Microsoft.Net.Http.Headers.EntityTagHeaderValue($"\"{id:N}\"");
            ctx.Response.GetTypedHeaders().ETag = tag;
            ctx.Response.Headers.CacheControl = LogoCache;
            if (ctx.Request.GetTypedHeaders().IfNoneMatch?.Any(t => t.Tag == "*" || t.Compare(tag, false)) == true)
                return Results.StatusCode(304);
        }
        return store.Read(id, FileName("logo"), "image/png", staff ? "no-store" : LogoCache, ctx);
    }

    static async Task<IResult> Upload(Store db, Storage store, ImageStorage images, HttpContext ctx, Submissions.Pending? pending = null)
    {
        if (!ctx.Request.HasFormContentType) return Auth.Error(ctx, 400, field: "file");
        if (!await Worker.WaitAsync(0)) return Auth.Error(ctx, 429);
        var id = Guid.NewGuid();
        var temp = Path.Combine(store.Root, id.ToString("N") + ".tmp");
        try
        {
            var form = await ctx.Request.ReadFormAsync(ctx.RequestAborted);
            var purpose = pending != null ? "submission" : form.ContainsKey("purpose") ? form["purpose"].ToString() : "cat";
            if (purpose == "logo" && !ctx.User.IsInRole("Admin")) return Auth.Error(ctx, 403);
            var isLogo = IsLogo(purpose);
            if (form.Files.Count != 1 || form.Files.GetFile("file") is not IFormFile file || file.Length == 0 ||
                (pending == null && purpose is not ("cat" or "contact") && !isLogo)) return Auth.Error(ctx, 400, field: "file");
            if (file.Length > MaxBytes || (pending != null && file.Length == MaxBytes)) return Auth.Error(ctx, 413);
            using var buffer = new MemoryStream((int)file.Length);
            await file.CopyToAsync(buffer, ctx.RequestAborted);
            Directory.CreateDirectory(temp);
            var asset = Encode(buffer.GetBuffer(), temp, id, pending == null ? Catalog.Actor(ctx) : Guid.Empty, purpose);
            if (asset == null) return Auth.Error(ctx, 400, title: isLogo ? "请上传已裁切为正方形的有效标识图片" :
                "请选择有效的单帧 JPEG、PNG 或 WebP 照片，最多 2400 万像素", field: "file");
            if (pending != null)
            {
                var jpeg = await File.ReadAllBytesAsync(Path.Combine(temp, "detail.jpg"), ctx.RequestAborted);
                return pending.Add(id, jpeg) ? Results.Ok(new { id }) : Auth.Error(ctx, 429);
            }
            await using var tx = await db.Database.BeginTransactionAsync(ctx.RequestAborted);
            var provider = isLogo || purpose == "contact" ? images.LocalStore :
                images.Select((await ImageStorage.CurrentForWrite(db, ctx.RequestAborted)).ImageProvider);
            if (provider == null) return Auth.Error(ctx, 503, "image_provider_unavailable", "图片存储暂不可用");
            await provider.Write(id, temp, ctx.RequestAborted);
            // Only completed uploads are registered. An uncertain commit must never remove live files.
            db.Assets.Add(asset);
            await db.SaveChangesAsync(ctx.RequestAborted);
            await tx.CommitAsync(ctx.RequestAborted);
            return Results.Created("/api/v1/admin/media/" + id + "/" + (isLogo ? "logo" : purpose == "contact" ? "contact" : "detail"), new { id });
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
        var isLogo = IsLogo(purpose);
        if (isLogo && w != h) return null;
        using var source = new SKBitmap(w, h);
        if (codec.GetPixels(source.Info, source.GetPixels()) != SKCodecResult.Success) return null;
        using var image = SKImage.FromBitmap(source);
        int orientation = (int)codec.EncodedOrigin;
        bool swap = orientation >= 5;
        int width = swap ? h : w, height = swap ? w : h;
        long total = 0;
        Dictionary<string, int> variants = purpose switch
        {
            "contact" => new() { ["contact"] = 1280 },
            "submission" => new() { ["detail"] = 1800 },
            _ when isLogo => new() { ["logo"] = LogoSize },
            _ => Sizes
        };
        foreach (var (size, limit) in variants)
        {
            float scale = Math.Min(1f, (float)limit / Math.Max(width, height));
            int x = Math.Max(1, (int)Math.Round(width * scale)), y = Math.Max(1, (int)Math.Round(height * scale));
            using var output = new SKBitmap(x, y);
            using var canvas = new SKCanvas(output);
            canvas.Clear(isLogo ? SKColors.Transparent : SKColors.White);
            canvas.Translate(x / 2f, y / 2f);
            canvas.Scale((float)x / width, (float)y / height);
            if (orientation is 2 or 5 or 7) canvas.Scale(-1, 1);
            if (orientation == 4) canvas.Scale(1, -1);
            canvas.RotateDegrees(orientation switch { 3 => 180, 5 or 6 => 90, 7 or 8 => -90, _ => 0 });
            canvas.DrawImage(image, -w / 2f, -h / 2f, new SKSamplingOptions(SKFilterMode.Linear));
            using var encoded = output.Encode(isLogo ? SKEncodedImageFormat.Png : SKEncodedImageFormat.Jpeg, 86);
            using var file = File.Create(Path.Combine(folder, FileName(size)));
            encoded.SaveTo(file);
            total += file.Length;
        }
        return new(id, actor, DateTime.UtcNow, purpose, width, height, total);
    }
}
