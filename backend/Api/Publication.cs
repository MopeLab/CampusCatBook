using Microsoft.EntityFrameworkCore;

public record Transition(long ExpectedVersion);

public static partial class Catalog
{
    static void MapPublication(WebApplication app, RouteGroupBuilder admin)
    {
        app.MapGet("/api/v1/cats/{id}", async (Guid id, Store db, ImageStorage images, HttpContext ctx) =>
        {
            var cat = await PublicCats(db).SingleOrDefaultAsync(c => c.Id == id, ctx.RequestAborted);
            return cat == null ? Auth.Error(ctx, 404) : await PublicDetail(cat, db, images, ctx.RequestAborted);
        });
        app.MapGet("/api/v1/cats/random", async (Store db, ImageStorage images, HttpContext ctx) =>
        {
            var cat = await PublicCats(db).OrderBy(c => EF.Functions.Random()).FirstOrDefaultAsync(ctx.RequestAborted);
            return cat == null ? Results.NoContent() : await PublicDetail(cat, db, images, ctx.RequestAborted);
        });
        admin.MapPost("/cats/{id}/publish", (Guid id, Transition input, Store db, ImageStorage images, HttpContext ctx) =>
            Change(db, id, input.ExpectedVersion, ctx, cat => Publish(db, images, cat, ctx)));
        admin.MapPost("/cats/{id}/unpublish", (Guid id, Transition input, Store db, HttpContext ctx) =>
            Change(db, id, input.ExpectedVersion, ctx, cat => Task.FromResult(Unpublish(db, cat, ctx))));
    }

    static IQueryable<Cat> PublicCats(Store db) => db.Cats.AsNoTracking()
        .Where(c => c.Revisions.Any(r => r.Live))
        .Include(c => c.Revisions.Where(r => r.Live)).ThenInclude(r => r.Photos);

    static async Task<IResult> PublicDetail(Cat cat, Store db, ImageStorage images, CancellationToken ct)
    {
        var detail = Published(cat, cat.Revisions.Single());
        if (detail.CoverId == null) return Results.Ok(detail);
        var settings = await db.Set<Settings>().AsNoTracking().SingleAsync(ct);
        if (settings.ImageProvider == ImageStorage.Oss && images.Select(settings.ImageProvider) is { } provider)
        {
            var cache = ImageStorage.CacheControl(settings);
            detail = detail with
            {
                PhotoUrls = detail.PhotoIds.Select(photo => Media.SignedUrl(provider, photo, "detail", cache)!).ToArray()
            };
        }
        return Results.Ok(detail);
    }

    static void Record(Store db, Cat cat, HttpContext ctx, string action) =>
        db.Add(new Audit(Guid.NewGuid(), cat.Id, Actor(ctx), action, cat.Version + 1, DateTime.UtcNow));

    static async Task<IResult?> Publish(Store db, ImageStorage images, Cat cat, HttpContext ctx)
    {
        var draft = cat.Revisions.SingleOrDefault(r => r.PublishedAt == null);
        if (draft == null) return Auth.Error(ctx, 409, "invalid_state", "请先保存草稿");
        var d = Editable(draft);
        var error = await Validate(db, d, ctx);
        if (error != null) return error;
        if (draft.SearchName.Length == 0) return Auth.Error(ctx, 400, title: "请填写主名", field: "name");
        if (d.CoatColor == null) return Auth.Error(ctx, 400, title: "请选择花色", field: "coatColor");
        if (d.PhotoIds.Length > 0)
        {
            var settings = await ImageStorage.CurrentForWrite(db, ctx.RequestAborted);
            var provider = images.Select(settings.ImageProvider);
            if (provider == null) return Auth.Error(ctx, 503, "image_provider_unavailable", "图片存储暂不可用");
            var ready = await Task.WhenAll(d.PhotoIds.Select(id => Media.Ready(provider, id, ctx.RequestAborted)));
            if (ready.Any(exists => !exists))
                return Auth.Error(ctx, 400, title: "请移除不可用的照片或重新上传", field: "photoIds");
        }
        // Campus deactivation must take the same row lock before checking live references.
        if (d.CampusId is Guid campus)
            await db.Database.ExecuteSqlAsync($"SELECT 1 FROM \"Campuses\" WHERE \"Id\"={campus} FOR UPDATE");
        if (!await db.Campuses.AnyAsync(c => c.Id == d.CampusId && c.Enabled))
            return Auth.Error(ctx, 400, title: "请选择启用中的校区", field: "campusId");
        if (cat.Revisions.SingleOrDefault(r => r.Live) is Revision previous)
        {
            previous.Live = false;
            await db.SaveChangesAsync();
        }
        draft.PublishedAt = DateTime.UtcNow;
        draft.Live = true;
        cat.FirstPublishedAt ??= draft.PublishedAt;
        Record(db, cat, ctx, "publish");
        return null;
    }

    static IResult? Unpublish(Store db, Cat cat, HttpContext ctx)
    {
        var live = cat.Revisions.SingleOrDefault(r => r.Live);
        if (live == null) return Auth.Error(ctx, 409, "invalid_state", "档案尚未公开");
        if (!cat.Revisions.Any(r => r.PublishedAt == null))
            cat.Revisions.Add(Copy(Editable(live), Actor(ctx)));
        live.Live = false;
        Record(db, cat, ctx, "unpublish");
        return null;
    }
}
