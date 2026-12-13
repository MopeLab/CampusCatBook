using Microsoft.EntityFrameworkCore;

public record TodayCat(DateOnly Date, CatCard? Cat);

public static partial class Catalog
{
    static async Task<IResult> TodayPublic(Store db, TodaySelection selection, ImageStorage images, CancellationToken ct)
    {
        var result = await selection.Read(db, ct);
        if (result.Cat is { CoverId: not null } card)
        {
            var settings = await db.Set<Settings>().AsNoTracking().SingleAsync(ct);
            if (settings.ImageProvider == ImageStorage.Oss && images.Select(settings.ImageProvider) is { } provider)
                result = result with { Cat = SignCover(card, provider, ImageStorage.CacheControl(settings)) };
        }
        return Results.Ok(result);
    }

    internal sealed class TodaySelection(TimeProvider clock) : IDisposable
    {
        sealed record Pick(DateOnly Date, Guid Id);
        readonly SemaphoreSlim gate = new(1);
        Pick? current;

        DateOnly BeijingDate() => DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime.AddHours(8));

        static IQueryable<CatCard> Cards(IQueryable<Revision> revisions) =>
            revisions.Select(r => new CatCard(r.CatId, r.Name, r.CampusId!.Value, r.CoatColor!,
                r.Photos.Where(p => p.Position == 0).Select(p => (Guid?)p.AssetId).FirstOrDefault(), r.LifeStatus)
                { Adoptable = r.Adoptable });

        public async Task<TodayCat> Read(Store db, CancellationToken ct)
        {
            var eligible = db.Revisions.Where(r => r.Live && r.LifeStatus == CatLifeStatus.Healthy);
            var date = BeijingDate();
            var previous = Volatile.Read(ref current);

            // Re-read the live revision so status changes and withdrawals take effect on the next request.
            if (await Find(previous, date) is { } card) return new(date, card);

            await gate.WaitAsync(ct);
            try
            {
                var selectionDate = BeijingDate();
                if ((current != previous || selectionDate != date) &&
                    await Find(current, selectionDate) is { } selected)
                    return new(selectionDate, selected);

                var replacement = await Cards(eligible.OrderBy(_ => EF.Functions.Random())).FirstOrDefaultAsync(ct);
                Volatile.Write(ref current, replacement == null ? null : new Pick(selectionDate, replacement.Id));
                return new(selectionDate, replacement);
            }
            finally { gate.Release(); }

            Task<CatCard?> Find(Pick? pick, DateOnly today) => pick?.Date == today
                ? Cards(eligible.Where(r => r.CatId == pick.Id)).SingleOrDefaultAsync(ct)
                : Task.FromResult<CatCard?>(null);
        }

        public void Dispose() => gate.Dispose();
    }
}
