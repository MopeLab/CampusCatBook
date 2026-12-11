using Microsoft.EntityFrameworkCore;
using System.Text.Json.Serialization;

public sealed record CatRelationInput(Guid TargetCatId, string Type, string ReverseType)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Label { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? ReverseLabel { get; init; }
}
public sealed record CatLink(Guid TargetCatId, string Name, string Type)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Label { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? CoatColor { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Guid? CoverId { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? CoverUrl { get; init; }
}
public sealed record AdminCatRelation(Guid TargetCatId, string Name, Guid? CampusId, string Type,
    string? ReverseType, Guid? OwnerCatId)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Label { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? ReverseLabel { get; init; }
}

public static partial class Catalog
{
    sealed record RelationRow(Guid TargetCatId, string Name, Guid? CampusId, string Type,
        string? ReverseType, Guid? OwnerCatId, string? CoatColor, Guid? CoverId, string? Label, string? ReverseLabel);

    internal const string RelationRoles = """
        (
            (
                ("Type" IN ('father', 'mother', 'parent') AND "ReverseType" IN ('son', 'daughter', 'child'))
                OR ("ReverseType" IN ('father', 'mother', 'parent') AND "Type" IN ('son', 'daughter', 'child'))
                OR ("Type" IN ('sibling', 'playmate') AND "ReverseType" = "Type")
            )
            AND "Label" IS NULL AND "ReverseLabel" IS NULL
        )
        OR (
            "Type" = 'custom' AND "ReverseType" = 'custom' AND "Label" IS NOT NULL
            AND length(btrim("Label")) > 0
            AND ("ReverseLabel" IS NULL OR length(btrim("ReverseLabel")) > 0)
        )
        """;

    static bool ParentRole(string? role) => role is "father" or "mother" or "parent";
    static bool ChildRole(string? role) => role is "son" or "daughter" or "child";
    static bool RelationLabelOk(string label) => TextOk(label, 40) && !label.Any(char.IsControl);
    const int MaxCatRelations = 50;

    static async Task<IResult> RelationTargets(Store db, Guid id, string? q, HttpContext ctx)
    {
        if (q?.Contains('\0') == true || q?.Length > 80) return Auth.Error(ctx, 400, field: "q");
        var term = Search(q ?? "");
        var results = await db.Revisions.AsNoTracking().Where(r => r.CatId != id &&
                (r.PublishedAt == null || (r.Live && !db.Revisions.Any(d => d.CatId == r.CatId && d.PublishedAt == null))) &&
                (term == "" || r.SearchName.Contains(term) || r.SearchAliases.Any(a => a.Contains(term))))
            .OrderByDescending(r => r.SearchName == term && term != "").ThenBy(r => r.Name).ThenBy(r => r.CatId)
            .Select(r => new { Id = r.CatId, r.Name, r.CampusId })
            .Take(20).ToArrayAsync(ctx.RequestAborted);
        return Results.Ok(results);
    }

    static async Task<IResult?> ValidateRelations(Store db, Guid id, CatRelationInput[] links, HttpContext ctx)
    {
        var ct = ctx.RequestAborted;
        IResult Invalid(string title) => Auth.Error(ctx, 400, "invalid_relation", title, "relations");
        if (links.Length > MaxCatRelations) return Invalid($"每份档案最多可录入 {MaxCatRelations} 条关系");
        if (links.Any(link => link == null || link.TargetCatId == id || link.TargetCatId == Guid.Empty ||
            !((ParentRole(link.Type) && ChildRole(link.ReverseType)) ||
              (ChildRole(link.Type) && ParentRole(link.ReverseType)) ||
              ((link.Type is "sibling" or "playmate" or "custom") && link.ReverseType == link.Type))))
            return Invalid("请选择另一只猫和有效的关系称呼");
        if (links.Any(link => link.Type == "custom" &&
            (string.IsNullOrWhiteSpace(link.Label) || !RelationLabelOk(link.Label.Trim()) ||
                (!string.IsNullOrWhiteSpace(link.ReverseLabel) && !RelationLabelOk(link.ReverseLabel.Trim())))))
            return Invalid("自定义关系名称需为 40 字以内的单行纯文本，反向名称可留空");
        var ids = links.Select(link => link.TargetCatId).Distinct().ToArray();
        if (ids.Length != links.Length) return Invalid("同一只猫只需关联一次");

        // Serialize changes to the graph across editors. Publishing and taking down a cat only
        // activate or copy links already covered by the draft/live checks.
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1680042967, 1)", ct);
        if (ids.Length == 0) return null;
        if (await db.Cats.CountAsync(cat => ids.Contains(cat.Id), ct) != ids.Length)
            return Invalid("关联的猫咪档案不存在");
        if (await db.Revisions.AnyAsync(r => ids.Contains(r.CatId) && (r.Live || r.PublishedAt == null) &&
            r.Relations.Any(link => link.TargetCatId == id), ct))
            return Auth.Error(ctx, 409, "relation_conflict", "对方档案已录入此关系，请在对方档案中修改", "relations");

        var parents = links.Where(link => ParentRole(link.Type)).Select(link => link.TargetCatId).ToArray();
        var children = links.Where(link => ChildRole(link.Type)).Select(link => link.TargetCatId).ToArray();
        if (parents.Length + children.Length == 0) return null;
        var cycle = await db.Database.SqlQuery<bool>($"""
            WITH RECURSIVE edges AS NOT MATERIALIZED (
                SELECT r."CatId", l."TargetCatId", l."Type", l."ReverseType"
                FROM "CatRelations" l JOIN "Revisions" r ON r."Id" = l."RevisionId"
                WHERE r."CatId" <> {id} AND (r."Live" OR r."PublishedAt" IS NULL)
            ), parents(child_id, parent_id) AS NOT MATERIALIZED (
                SELECT "CatId", "TargetCatId" FROM edges WHERE "Type" IN ('father', 'mother', 'parent')
                UNION ALL
                SELECT "TargetCatId", "CatId" FROM edges WHERE "ReverseType" IN ('father', 'mother', 'parent')
                UNION ALL
                SELECT {id}, parent_id FROM unnest({parents}::uuid[]) parent_id
                UNION ALL
                SELECT child_id, {id} FROM unnest({children}::uuid[]) child_id
            ), ancestors(id) AS (
                SELECT parent_id FROM parents WHERE child_id = {id}
                UNION
                SELECT p.parent_id FROM ancestors a JOIN parents p ON p.child_id = a.id WHERE a.id <> {id}
            )
            SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = {id}) AS "Value"
            """).SingleAsync(ct);
        return cycle ? Invalid("亲子关系不能形成循环，请核对关系方向") : null;
    }

    static async Task<AdminCat> AdminView(Store db, Cat cat, CancellationToken ct)
    {
        var links = await ReadRelations(db, cat.Id, includeDrafts: true, ct);
        return View(cat) with
        {
            Relations = links.Length == 0 ? null : links.Select(link => new AdminCatRelation(
                link.TargetCatId, link.Name, link.CampusId, link.Type, link.ReverseType, link.OwnerCatId)
                {
                    Label = link.Label, ReverseLabel = link.ReverseLabel
                }).ToArray()
        };
    }

    static Task<RelationRow[]> ReadRelations(Store db, Guid id, bool includeDrafts, CancellationToken ct) =>
        db.Database.SqlQuery<RelationRow>($"""
            WITH active AS NOT MATERIALIZED (
                SELECT r."Id", r."CatId", r."Name", r."CampusId", r."CoatColor" FROM "Revisions" r
                WHERE (r."Live" AND (NOT {includeDrafts} OR NOT EXISTS (
                    SELECT 1 FROM "Revisions" d WHERE d."CatId" = r."CatId" AND d."PublishedAt" IS NULL
                ))) OR ({includeDrafts} AND r."PublishedAt" IS NULL)
            ), edges AS NOT MATERIALIZED (
                SELECT a."CatId" AS owner, l."TargetCatId" AS target, l."Type", l."ReverseType", l."Label", l."ReverseLabel"
                FROM active a JOIN "CatRelations" l ON l."RevisionId" = a."Id"
            ), neighbors(source, target, owner, role, reverse_role, label, reverse_label) AS NOT MATERIALIZED (
                SELECT owner, target, owner, "Type", "ReverseType", "Label", "ReverseLabel" FROM edges
                UNION ALL
                SELECT target, owner, owner, "ReverseType", "Type", COALESCE("ReverseLabel", "Label"), "Label" FROM edges
            ), direct AS (
                SELECT target, owner, role, reverse_role, label, reverse_label FROM neighbors WHERE source = {id}
            ), siblings AS (
                SELECT child.target, CASE
                    WHEN bool_and(d.reverse_role = 'son' AND child.role = 'son') THEN 'brothers'
                    WHEN bool_and(d.reverse_role = 'daughter' AND child.role = 'daughter') THEN 'sisters'
                    WHEN bool_and((d.reverse_role = 'son' AND child.role = 'daughter')
                        OR (d.reverse_role = 'daughter' AND child.role = 'son')) THEN 'mixed-siblings'
                    ELSE 'sibling'
                END AS role
                FROM direct d JOIN active parent ON parent."CatId" = d.target
                -- Keep the child lookup parameterized by each parent so it uses the edge indexes.
                JOIN LATERAL (
                    SELECT target, role FROM neighbors
                    WHERE source = d.target AND role IN ('son', 'daughter', 'child') AND target <> {id}
                    OFFSET 0
                ) child ON true
                WHERE d.role IN ('father', 'mother', 'parent')
                    AND NOT EXISTS (SELECT 1 FROM direct WHERE target = child.target)
                GROUP BY child.target
            )
            SELECT links.target AS "TargetCatId", cat."Name", cat."CampusId", links.role AS "Type",
                links.reverse_role AS "ReverseType", links.owner AS "OwnerCatId",
                links.label AS "Label", links.reverse_label AS "ReverseLabel",
                cat."CoatColor", CASE WHEN NOT {includeDrafts} THEN (
                    SELECT photo."AssetId" FROM "Photo" photo WHERE photo."RevisionId" = cat."Id" AND photo."Position" = 0
                ) END AS "CoverId"
            FROM (
                SELECT * FROM direct
                UNION ALL
                SELECT target, NULL::uuid, role, NULL::varchar, NULL::varchar, NULL::varchar FROM siblings
            ) links JOIN active cat ON cat."CatId" = links.target
            ORDER BY CASE
                WHEN links.role IN ('father', 'mother', 'parent') THEN 0
                WHEN links.role IN ('son', 'daughter', 'child') THEN 2
                ELSE 1
            END, cat."Name", links.target
            """).ToArrayAsync(ct);
}
