using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

public static partial class Catalog
{
    record Anchor(DateTime Time, Guid Id);

    static async Task<IResult> ListPublic(Store db, HttpContext ctx, IDataProtectionProvider keys, ImageStorage images,
        string? q, Guid? campusId, string? coatColor, string? statusGroup, string? cursor, int? limit, bool? includeCoats)
    {
        var size = limit ?? 20;
        if (size is < 1 or > 50) return Auth.Error(ctx, 400, field: "limit");
        if (q?.Contains('\0') == true) return Auth.Error(ctx, 400, field: "q");
        if (coatColor != null && (!TextOk(coatColor, 40) || !await db.Coats.AnyAsync(c => c.Code == coatColor)))
            return Auth.Error(ctx, 400, field: "coatColor");
        var statuses = statusGroup == null ? null : CatLifeStatus.ForGroup(statusGroup);
        if (statusGroup != null && statuses == null) return Auth.Error(ctx, 400, field: "statusGroup");

        var term = Search(q ?? "");
        var scope = statusGroup == null
            ? JsonSerializer.Serialize(new { term, campusId, coatColor, size })
            : JsonSerializer.Serialize(new { term, campusId, coatColor, size, statusGroup });
        var protector = keys.CreateProtector("cats.v1", scope);
        var withCoats = includeCoats == true && cursor == null;
        var ct = ctx.RequestAborted;
        // The filter choices and first page must see the same published revisions.
        await using var snapshot = withCoats
            ? await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct)
            : null;
        var published = db.Revisions.Where(r => r.Live && (campusId == null || r.CampusId == campusId));
        var query = from cat in db.Cats
                    join r in published on cat.Id equals r.CatId
                    select new { cat.Id, time = cat.FirstPublishedAt!.Value, r };
        if (term.Length != 0)
            query = query.Where(x => x.r.SearchName.Contains(term) || x.r.SearchAliases.Any(a => a.Contains(term)));
        if (coatColor != null) query = query.Where(x => x.r.CoatColor == coatColor);
        if (statuses != null) query = query.Where(x => statuses.Contains(x.r.LifeStatus));
        if (cursor != null)
        {
            Anchor anchor;
            try { anchor = JsonSerializer.Deserialize<Anchor>(protector.Unprotect(cursor))!; }
            catch (Exception ex) when (ex is CryptographicException or FormatException or JsonException)
            { return Auth.Error(ctx, 400, "invalid_cursor", field: "cursor"); }
            query = query.Where(x => x.time < anchor.Time || (x.time == anchor.Time && x.Id.CompareTo(anchor.Id) < 0));
        }
        var rows = await query.OrderByDescending(x => x.time).ThenByDescending(x => x.Id)
            .Take(size + 1).Select(x => new
            {
                x.time,
                card = new CatCard(x.Id, x.r.Name, x.r.CampusId!.Value,
                x.r.CoatColor!, x.r.Photos.Where(p => p.Position == 0).Select(p => (Guid?)p.AssetId).FirstOrDefault(),
                x.r.LifeStatus) { Adoptable = x.r.Adoptable }
            }).ToListAsync(ct);
        var next = rows.Count <= size ? null : protector.Protect(JsonSerializer.Serialize(new Anchor(rows[size - 1].time, rows[size - 1].card.Id)));
        var coats = withCoats
            ? await db.Coats.Where(c => published.Any(r => r.CoatColor == c.Code))
                .OrderBy(c => c.Position).Select(c => new CoatOption(c.Code, c.Label)).ToArrayAsync(ct)
            : null;
        var cards = rows.Take(size).Select(x => x.card).ToArray();
        var settings = cards.Any(c => c.CoverId != null)
            ? await db.Set<Settings>().AsNoTracking().SingleAsync(ct)
            : null;
        if (snapshot != null) await snapshot.CommitAsync(ct);
        if (settings?.ImageProvider == ImageStorage.Oss && images.Select(settings.ImageProvider) is { } provider)
        {
            var cache = ImageStorage.CacheControl(settings);
            cards = cards.Select(c => SignCover(c, provider, cache)).ToArray();
        }
        return Results.Ok(new CatPage(cards, next) { AvailableCoats = coats });
    }

    static CatCard SignCover(CatCard card, IImageProvider provider, string cache) =>
        card.CoverId is Guid cover ? card with { CoverUrl = Media.SignedUrl(provider, cover, "card", cache) } : card;
}
