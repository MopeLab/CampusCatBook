using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

public static partial class Catalog
{
    sealed record ServerlessLink(Guid OwnerCatId, Guid TargetCatId);
    sealed record UnresolvedServerlessLink(string SourceId, string SourceName, string TargetName,
        string Reason, string[] CandidateSourceIds);
    sealed record ServerlessRelationPlan(List<ServerlessLink> Links, List<UnresolvedServerlessLink> Unresolved,
        Cat[] BackfilledDrafts, int SkippedExistingRelations);

    static (Guid, Guid) CatPair(Guid first, Guid second) =>
        first.CompareTo(second) < 0 ? (first, second) : (second, first);

    static async Task<ServerlessRelationPlan> PlanServerlessRelations(Store db, List<ServerlessRow> rows,
        List<Cat> newCats, HashSet<Guid> existing, ServerlessOptions options)
    {
        var newDrafts = newCats.ToDictionary(cat => cat.Id, cat => cat.Revisions.Single());
        var oldCats = new Dictionary<Guid, Cat>();
        var oldDrafts = new Dictionary<Guid, Revision>();
        var existingPairs = new HashSet<(Guid, Guid)>();
        if (options.BackfillRelations && existing.Count > 0)
        {
            var ids = existing.ToArray();
            if (options.Apply)
            {
                // Both ends are locked before checking the graph. The editor takes the same
                // row lock on the owner before writing relations.
                await db.Database.ExecuteSqlAsync($"""
                    SELECT 1 FROM "Cats" WHERE "Id" = ANY({ids}) ORDER BY "Id" FOR NO KEY UPDATE
                    """);
            }
            oldCats = await db.Cats.Where(cat => ids.Contains(cat.Id) && cat.Version == 1 && cat.FirstPublishedAt == null)
                .Include(cat => cat.Revisions.Where(revision => revision.PublishedAt == null))
                .ThenInclude(revision => revision.Relations)
                .ToDictionaryAsync(cat => cat.Id);
            oldDrafts = oldCats.Values.SelectMany(cat => cat.Revisions).ToDictionary(revision => revision.CatId);
            var edges = await db.Revisions.Where(revision => ids.Contains(revision.CatId) &&
                    (revision.Live || revision.PublishedAt == null))
                .SelectMany(revision => revision.Relations.Where(link => ids.Contains(link.TargetCatId)),
                    (revision, link) => new { revision.CatId, link.TargetCatId })
                .ToArrayAsync();
            existingPairs = edges.Select(edge => CatPair(edge.CatId, edge.TargetCatId)).ToHashSet();
        }

        var names = rows.ToLookup(row => Search(row.SourceName));
        var aliases = rows.SelectMany(row => row.Aliases.Select(alias => (Name: Search(alias), Row: row)))
            .ToLookup(entry => entry.Name, entry => entry.Row);
        var seen = new HashSet<(Guid, Guid)>();
        var links = new List<ServerlessLink>();
        var unresolved = new List<UnresolvedServerlessLink>();
        var backfilled = new HashSet<Guid>();
        var skippedExisting = 0;
        foreach (var row in rows.OrderBy(row => row.SourceId, StringComparer.Ordinal))
        {
            var references = Regex.Split(row.RelatedCats, @"[\s、，,；;]+")
                .Where(value => value.Length > 0).DistinctBy(Search);
            foreach (var reference in references)
            {
                void Report(string reason, params string[] candidates) =>
                    unresolved.Add(new(row.SourceId, row.SourceName, reference, reason, candidates));

                var name = Search(reference);
                var candidates = (names.Contains(name) ? names[name] : aliases[name]).ToArray();
                if (candidates.Length != 1)
                {
                    Report(candidates.Length == 0 ? "missing" : "ambiguous",
                        candidates.Select(cat => cat.SourceId).Order(StringComparer.Ordinal).ToArray());
                    continue;
                }
                var target = candidates[0];
                if (row.CatId == target.CatId)
                {
                    Report("self", target.SourceId);
                    continue;
                }

                var pair = CatPair(row.CatId, target.CatId);
                if (!seen.Add(pair)) continue;
                var hasNewCat = newDrafts.ContainsKey(row.CatId) || newDrafts.ContainsKey(target.CatId);
                if (existingPairs.Contains(pair) ||
                    (!hasNewCat && !(oldDrafts.ContainsKey(row.CatId) && oldDrafts.ContainsKey(target.CatId))))
                {
                    skippedExisting++;
                    continue;
                }

                var drafts = hasNewCat ? newDrafts : oldDrafts;
                var (ownerId, owner) = new[] { row.CatId, target.CatId }
                    .Select(id => (Id: id, Revision: drafts.GetValueOrDefault(id)))
                    .FirstOrDefault(candidate => candidate.Revision != null && candidate.Revision.Relations.Count < MaxCatRelations);
                if (owner == null)
                {
                    Report("limit", target.SourceId);
                    continue;
                }
                var targetId = ownerId == row.CatId ? target.CatId : row.CatId;
                owner.Relations.Add(new(owner.Id, targetId, "custom", "custom", "关联猫咪", null));
                links.Add(new(ownerId, targetId));
                if (!hasNewCat) backfilled.Add(ownerId);
            }
        }
        return new(links, unresolved, backfilled.Select(id => oldCats[id]).ToArray(), skippedExisting);
    }
}
