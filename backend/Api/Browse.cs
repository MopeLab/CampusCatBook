using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

public static partial class Catalog
{
    record Anchor(DateTime Time, Guid Id);

    static async Task<IResult> ListPublic(Store db, HttpContext ctx, IDataProtectionProvider keys, ImageStorage images,
        string? q, Guid? campusId, string? coatColor, string? cursor, int? limit)
    {
        var size = limit ?? 20;
        if (size is < 1 or > 50) return Auth.Error(ctx, 400, field: "limit");
        if (q?.Contains('\0') == true) return Auth.Error(ctx, 400, field: "q");
        if (coatColor != null && (!TextOk(coatColor, 40) || !await db.Coats.AnyAsync(c => c.Code == coatColor)))
            return Auth.Error(ctx, 400, field: "coatColor");

        var term = Search(q ?? "");
        var scope = JsonSerializer.Serialize(new { term, campusId, coatColor, size });
        var protector = keys.CreateProtector("cats.v1", scope);
        var query = from cat in db.Cats
                    from r in cat.Revisions
                    where r.Live
                    select new { cat.Id, time = cat.FirstPublishedAt!.Value, r };
        if (term.Length != 0)
            query = query.Where(x => x.r.SearchName.Contains(term) || x.r.SearchAliases.Any(a => a.Contains(term)));
        if (campusId != null) query = query.Where(x => x.r.CampusId == campusId);
        if (coatColor != null) query = query.Where(x => x.r.CoatColor == coatColor);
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
                x.r.CoatColor!, x.r.Photos.Where(p => p.Position == 0).Select(p => (Guid?)p.AssetId).FirstOrDefault() ?? Media.DefaultCoverId)
            }).ToListAsync();
        var next = rows.Count <= size ? null : protector.Protect(JsonSerializer.Serialize(new Anchor(rows[size - 1].time, rows[size - 1].card.Id)));
        var settings = await db.Set<Settings>().AsNoTracking().SingleAsync(ctx.RequestAborted);
        var provider = images.Select(settings.ImageProvider);
        var cache = ImageStorage.CacheControl(settings);
        return Results.Ok(new CatPage(rows.Take(size).Select(x => x.card with
        {
            CoverUrl = Media.SignedUrl(provider, x.card.CoverId, "card", cache)
        }).ToArray(), next));
    }
}
