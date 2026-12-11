using Microsoft.EntityFrameworkCore;

public record Transition(long ExpectedVersion);

public static partial class Catalog
{
    static void MapPublication(WebApplication app, RouteGroupBuilder admin)
    {
        app.MapGet("/api/v1/cats/{id}", (Guid id, Store db, ImageStorage images, HttpContext ctx) =>
            PublicDetail(db, images, ctx, id));
        app.MapGet("/api/v1/cats/random", (Store db, ImageStorage images, HttpContext ctx) =>
            PublicDetail(db, images, ctx));
        admin.MapPost("/cats/{id}/publish", (Guid id, Transition input, Store db, ImageStorage images, HttpContext ctx) =>
            Change(db, id, input.ExpectedVersion, ctx, cat => Publish(db, images, cat, ctx)));
        admin.MapPost("/cats/{id}/unpublish", (Guid id, Transition input, Store db, HttpContext ctx) =>
            Change(db, id, input.ExpectedVersion, ctx, cat => Task.FromResult(Unpublish(db, cat, ctx))));
    }

    static IQueryable<Cat> PublicCats(Store db) => db.Cats.AsNoTracking()
        .Where(c => c.Revisions.Any(r => r.Live))
        .Include(c => c.Revisions.Where(r => r.Live)).ThenInclude(r => r.Photos);

    static async Task<IResult> PublicDetail(Store db, ImageStorage images, HttpContext ctx, Guid? id = null)
    {
        var ct = ctx.RequestAborted;
        await using var snapshot = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var query = PublicCats(db);
        var cat = id.HasValue ? await query.SingleOrDefaultAsync(c => c.Id == id, ct) :
            await query.OrderBy(c => EF.Functions.Random()).FirstOrDefaultAsync(ct);
        if (cat == null) return id.HasValue ? Auth.Error(ctx, 404) : Results.NoContent();
        var links = await ReadRelations(db, cat.Id, includeDrafts: false, ct);
        var related = links.Select(link => new CatLink(link.TargetCatId, link.Name, link.Type)
        {
            Label = link.Label,
            CoatColor = link.CoatColor,
            CoverId = link.CoverId
        }).ToArray();
        var detail = Published(cat, cat.Revisions.Single()) with
        {
            Relations = related.Length == 0 ? null : related
        };
        if (detail.CoverId == null && !related.Any(link => link.CoverId.HasValue)) return Results.Ok(detail);
        var settings = await db.Set<Settings>().AsNoTracking().SingleAsync(ct);
        if (settings.ImageProvider == ImageStorage.Oss && images.Select(settings.ImageProvider) is { } provider)
        {
            var cache = ImageStorage.CacheControl(settings);
            detail = detail with
            {
                PhotoUrls = detail.CoverId.HasValue
                    ? detail.PhotoIds.Select(photo => Media.SignedUrl(provider, photo, "detail", cache)!).ToArray()
                    : null,
                Relations = detail.Relations?.Select(link => link.CoverId is Guid cover
                    ? link with { CoverUrl = Media.SignedUrl(provider, cover, "card", cache) }
                    : link).ToArray()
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
