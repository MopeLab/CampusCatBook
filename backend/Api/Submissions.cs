using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using System.Text.Json.Serialization;

internal static class Submissions
{
    // A temporary upload ID is a single-use capability. Never expose staged bytes by URL.
    internal sealed class Pending
    {
        readonly Dictionary<Guid, (byte[] Bytes, DateTime Until)> files = [];
        readonly Lock gate = new();

        public bool Add(Guid id, byte[] bytes)
        {
            lock (gate)
            {
                var now = DateTime.UtcNow;
                foreach (var key in files.Where(x => x.Value.Until <= now).Select(x => x.Key).ToArray())
                    files.Remove(key);
                if (files.Count >= 256 || files.Values.Sum(x => x.Bytes.Length) + bytes.Length > 64 * 1024 * 1024)
                    return false;
                files.Add(id, (bytes, now.AddMinutes(15)));
                return true;
            }
        }

        public byte[][]? Take(Guid[] ids)
        {
            lock (gate)
            {
                if (ids.Any(id => !files.TryGetValue(id, out var f) || f.Until <= DateTime.UtcNow)) return null;
                var result = ids.Select(id => files[id].Bytes).ToArray();
                foreach (var id in ids) files.Remove(id);
                return result;
            }
        }
    }

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    internal record Input(string Kind, string? Title, string? Content, string? Location, string? Contact,
        Dictionary<string, string>? Diagnostics, Guid[]? Images, string? PhotoCredit);

    static readonly string[] Fields =
    [
        "brand", "model", "system", "platform", "wechat", "sdk", "version", "renderer",
        "networkType", "screenWidth", "screenHeight", "pixelRatio", "windowWidth", "windowHeight",
        "screenTop", "statusBarHeight", "safeAreaWidth", "safeAreaHeight", "safeAreaLeft", "safeAreaTop",
        "safeAreaRight", "safeAreaBottom", "fontSizeSetting", "fontSizeScaleFactor"
    ];

    public static void Map(WebApplication app, RouteGroupBuilder admin)
    {
        app.MapPost("/api/v1/submissions", Create).RequireRateLimiting("submit");
        admin.MapGet("/submissions", List);
        admin.MapGet("/submissions/images/{id:guid}", async (Guid id, Store db, ImageStorage images, HttpContext ctx) =>
            await db.Set<Submission>().AnyAsync(s => s.Images.Contains(id), ctx.RequestAborted)
                ? images.LocalStore.Read(id, "detail.jpg", "image/jpeg", "no-store", ctx)
                : Auth.Error(ctx, 404));
    }

    static async Task<IResult> Create(Input input, Store db, Pending pending, Storage storage, HttpContext ctx)
    {
        string title = input.Title?.Trim() ?? "", content = input.Content?.Trim() ?? "",
            location = input.Location?.Trim() ?? "", contact = input.Contact?.Trim() ?? "";
        var sighting = input.Kind is "known" or "unknown";
        if (sighting ? location == "" || title != "" :
            input.Kind is not ("work" or "app" or "other") || title == "" || content == "" || location != "")
            return Auth.Error(ctx, 400, title: "请检查类型，并填写反馈标题和内容或目击地点");
        if (title.Length > 100 || content.Length > 4000 || location.Length > 200 || contact.Length > 200 ||
            new[] { title, content, location, contact }.Any(s => s.Contains('\0')))
            return Auth.Error(ctx, 400, title: "文字超长或包含无效字符");
        var credit = string.IsNullOrWhiteSpace(input.PhotoCredit) ? null : input.PhotoCredit.Trim();
        if (credit != null && (!sighting || credit.Length > 60 || credit.Any(char.IsControl)))
            return Auth.Error(ctx, 400, title: "照片署名仅用于猫猫投稿，请填写 60 字以内的单行文字", field: "photoCredit");
        var info = input.Diagnostics;
        if (info != null && (input.Kind != "app" || info.Any(x => !Fields.Contains(x.Key) ||
            x.Value is not { Length: <= 128 } || x.Value.Any(char.IsControl))))
            return Auth.Error(ctx, 400, field: "diagnostics");
        var ids = input.Images ?? [];
        if (ids.Length > 9 || ids.Distinct().Count() != ids.Length) return Auth.Error(ctx, 400, field: "images");
        var bytes = pending.Take(ids);
        if (bytes == null) return Auth.Error(ctx, 400, title: "图片已失效，请重新提交", field: "images");

        var ct = ctx.RequestAborted;
        var row = new Submission(0, DateTime.UtcNow, input.Kind, title, content, location, contact,
            info == null ? null : JsonSerializer.Serialize(info), ids, credit);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        db.Add(row);
        await db.SaveChangesAsync(ct);
        var written = new List<string>();
        try
        {
            for (int i = 0; i < ids.Length; i++)
            {
                var folder = Path.Combine(storage.Root, ids[i].ToString("N"));
                Directory.CreateDirectory(folder);
                written.Add(folder);
                await File.WriteAllBytesAsync(Path.Combine(folder, "detail.jpg"), bytes[i], ct);
            }
        }
        catch
        {
            foreach (var folder in written) Directory.Delete(folder, true);
            throw;
        }
        await transaction.CommitAsync(ct);
        return Results.NoContent();
    }

    static async Task<IResult> List(long? before, Store db, CancellationToken ct)
    {
        var rows = await db.Set<Submission>().AsNoTracking().Where(s => before == null || s.Id < before)
            .OrderByDescending(s => s.Id).Take(21).ToListAsync(ct);
        return Results.Ok(new
        {
            next = rows.Count > 20 ? rows[19].Id : (long?)null,
            items = rows.Take(20).Select(s => new
            {
                s.Id, s.CreatedAt, s.Kind, s.Title, s.Content, s.Location, s.Contact, s.PhotoCredit, s.Images,
                diagnostics = s.Diagnostics == null ? null : JsonSerializer.Deserialize<Dictionary<string, string>>(s.Diagnostics)
            })
        });
    }
}
