using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

public record CustomField(string Label, string Value);
public record Draft(string Name, Guid? CampusId, string? CoatColor, string[] Aliases, Guid[] PhotoIds, string Marks, string Bio)
{
    public string? Location { get; init; }
    public string? Gender { get; init; }
    public bool Adoptable { get; init; }
    public string NeuterStatus { get; init; } = CatNeuterStatus.Unknown;
    public DateOnly? NeuterDate { get; init; }
    public string? Notes { get; init; }
    public string? Temperament { get; init; }
    public string LifeStatus { get; init; } = CatLifeStatus.Healthy;
    public DateOnly? StatusDate { get; init; }
    public string? StatusNote { get; init; }
    public CustomField[] CustomFields { get; init; } = [];
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CatRelationInput[]? Relations { get; init; }
}
public record Detail(Guid Id, string Name, Guid CampusId, string CoatColor, Guid? CoverId, string[] Aliases,
    Guid[] PhotoIds, string Marks, string Bio, DateTime FirstPublishedAt, DateTime PublishedAt)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Location { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Gender { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public bool Adoptable { get; init; }
    public string NeuterStatus { get; init; } = CatNeuterStatus.Unknown;
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DateOnly? NeuterDate { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Notes { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Temperament { get; init; }
    public string LifeStatus { get; init; } = CatLifeStatus.Healthy;
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DateOnly? StatusDate { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? StatusNote { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CustomField[]? CustomFields { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string[]? PhotoUrls { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CatLink[]? Relations { get; init; }
}
public record AdminCat(Guid Id, long Version, string Status, Detail? Published, Draft? Draft)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public AdminCatRelation[]? Relations { get; init; }
}
public record SaveInput(long ExpectedVersion, Draft Draft);
public record CatCard(Guid Id, string Name, Guid CampusId, string CoatColor, Guid? CoverId, string LifeStatus)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public bool Adoptable { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? CoverUrl { get; init; }
}
public record CoatOption(string Code, string Label);
public record CatPage(CatCard[] Items, string? NextCursor)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CoatOption[]? AvailableCoats { get; init; }
}

public static partial class Catalog
{
    public static Guid Actor(HttpContext ctx) => Guid.Parse(ctx.User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    static string Search(string s) => s.Normalize(NormalizationForm.FormKC).Trim().ToUpperInvariant();
    static Guid[] Photos(Revision r) => r.Photos.OrderBy(p => p.Position).Select(p => p.AssetId).ToArray();
    static CustomField[] Fields(Revision r) => JsonSerializer.Deserialize<CustomField[]>(r.CustomFieldsJson)!;
    static Draft Editable(Revision r) => new(r.Name, r.CampusId, r.CoatColor, r.Aliases, Photos(r), r.Marks, r.Bio)
    {
        Location = r.Location, NeuterStatus = r.NeuterStatus, Temperament = r.Temperament,
        Gender = r.Gender, Adoptable = r.Adoptable, NeuterDate = r.NeuterDate, Notes = r.Notes,
        LifeStatus = r.LifeStatus, StatusDate = r.StatusDate, StatusNote = r.StatusNote, CustomFields = Fields(r),
        Relations = r.Relations.OrderBy(link => link.TargetCatId)
            .Select(link => new CatRelationInput(link.TargetCatId, link.Type, link.ReverseType)
            {
                Label = link.Label, ReverseLabel = link.ReverseLabel
            }).ToArray()
    };
    static Detail Published(Cat cat, Revision r, bool includeEmptyFields = false)
    {
        var photos = Photos(r);
        var fields = Fields(r);
        if (!includeEmptyFields) fields = fields.Where(f => f.Value.Length > 0).ToArray();
        return new(cat.Id, r.Name, r.CampusId!.Value, r.CoatColor!, photos.Length > 0 ? photos[0] : null, r.Aliases, photos, r.Marks, r.Bio,
            cat.FirstPublishedAt!.Value, r.PublishedAt!.Value)
        {
            Location = r.Location, NeuterStatus = r.NeuterStatus, Temperament = r.Temperament,
            Gender = r.Gender, Adoptable = r.Adoptable, NeuterDate = r.NeuterDate, Notes = r.Notes,
            LifeStatus = r.LifeStatus, StatusDate = r.StatusDate, StatusNote = r.StatusNote, CustomFields = fields.Length == 0 ? null : fields
        };
    }
    static AdminCat View(Cat cat)
    {
        var live = cat.Revisions.SingleOrDefault(r => r.Live);
        var draft = cat.Revisions.SingleOrDefault(r => r.PublishedAt == null);
        return new(cat.Id, cat.Version, PublicationStatus(cat, live),
            live == null ? null : Published(cat, live, includeEmptyFields: true), draft == null ? null : Editable(draft));
    }

    static IQueryable<Cat> Current(Store db) => db.Cats.Include(c => c.Revisions.Where(r => r.Live || r.PublishedAt == null)).ThenInclude(r => r.Photos);
    static IQueryable<Cat> WithRelations(Store db) => Current(db)
        .Include(c => c.Revisions.Where(r => r.Live || r.PublishedAt == null)).ThenInclude(r => r.Relations)
        .AsSplitQuery();

    public static void Map(WebApplication app, RouteGroupBuilder admin)
    {
        MapPublication(app, admin);
        MapSchool(admin);
        SchoolCards.Map(admin);
        app.MapGet("/api/v1/config", Config);
        app.MapGet("/api/v1/cats", ListPublic);
        app.MapGet("/api/v1/cats/today", TodayPublic);
        admin.MapPost("/cats", async (Store db, HttpContext ctx) =>
        {
            var cat = new Cat { Revisions = [new Revision { Author = Actor(ctx) }] };
            db.Add(cat);
            await db.SaveChangesAsync();
            return Results.Created("/api/v1/admin/cats/" + cat.Id, View(cat));
        });
        admin.MapGet("/cats", async (Store db, int? offset, string? status, Guid? campusId, string? q) =>
        {
            var query = Current(db).AsNoTracking();
            if (status == "published") query = query.Where(c => c.Revisions.Any(r => r.Live));
            if (status == "draft") query = query.Where(c => c.FirstPublishedAt == null);
            if (status == "unpublished") query = query.Where(c => c.FirstPublishedAt != null && !c.Revisions.Any(r => r.Live));
            if (q?.Contains('\0') == true) throw new BadHttpRequestException("Invalid keyword");
            var term = Search(q ?? "");
            query = query.Where(c => c.Revisions.Any(r => (r.Live || (status != "published" && r.PublishedAt == null)) &&
                (campusId == null || r.CampusId == campusId) && (term == "" || r.SearchName.Contains(term) || r.SearchAliases.Any(a => a.Contains(term)))));
            var cats = await query.OrderByDescending(c => c.UpdatedAt).ThenBy(c => c.Id)
                .Skip(Math.Max(offset ?? 0, 0)).Take(21).ToListAsync();
            var ids = cats.SelectMany(c => c.Revisions).Select(r => r.Author).Distinct().ToArray();
            var authors = await db.Users.Where(u => ids.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.UserName);
            return new
            {
                items = cats.Take(20).Select(c =>
                {
                    var draft = c.Revisions.SingleOrDefault(r => r.PublishedAt == null);
                    var live = c.Revisions.SingleOrDefault(r => r.Live);
                    var current = draft ?? live!;
                    return new { c.Id, status = PublicationStatus(c, live), editor = authors.GetValueOrDefault(current.Author), liveCampusId = live?.CampusId, current.Name, hasDraft = draft != null };
                }),
                hasMore = cats.Count > 20
            };
        });
        admin.MapGet("/cats/temperaments", (Store db, CancellationToken ct) => db.TemperamentOptions
            .OrderBy(option => option.Value).Select(option => option.Value).ToArrayAsync(ct));
        admin.MapGet("/cats/{id}/relation-targets", RelationTargets);
        admin.MapGet("/cats/{id}", async (Store db, Guid id, HttpContext ctx) =>
        {
            var ct = ctx.RequestAborted;
            await using var snapshot = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
            var cat = await WithRelations(db).AsNoTracking().SingleOrDefaultAsync(c => c.Id == id, ct);
            return cat == null ? Auth.Error(ctx, 404) : Results.Ok(await AdminView(db, cat, ct));
        });
        admin.MapPut("/cats/{id}/draft", (Store db, Guid id, SaveInput input, HttpContext ctx) =>
            Change(db, id, input.ExpectedVersion, ctx, cat => Save(db, cat, input.Draft, ctx)));
    }

    static string PublicationStatus(Cat cat, Revision? live) =>
        live != null ? "published" : cat.FirstPublishedAt == null ? "draft" : "unpublished";

    static async Task<IResult> Config(Store db, HttpContext ctx)
    {
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead);
        var s = await db.Set<Settings>().SingleAsync();
        var tag = new Microsoft.Net.Http.Headers.EntityTagHeaderValue($"\"display-cards-{s.Version}\"");
        ctx.Response.GetTypedHeaders().ETag = tag;
        ctx.Response.Headers.CacheControl = "private, no-cache";
        if (ctx.Request.GetTypedHeaders().IfNoneMatch?.Any(t => t.Tag == "*" || t.Compare(tag, false)) == true)
            return Results.StatusCode(304);
        var campuses = await db.Campuses.Where(c => c.Enabled).OrderBy(c => c.Position).Select(c => new { c.Id, c.Name }).ToArrayAsync();
        var coatColors = await db.Coats.OrderBy(c => c.Position).Select(c => new { c.Code, c.Label, c.Guide }).ToArrayAsync();
        var notice = SchoolCards.Notice(s);
        return Results.Ok(new { s.Version, s.SchoolName, s.DisplayName, s.AboutFooter, s.LogoId, s.Theme, s.PrimaryColor, s.ImageProvider,
            campuses, coatColors, sections = SchoolCards.Read(s), notice = notice.Body.Any(run => !string.IsNullOrWhiteSpace(run.Text)) ? notice : null,
            contact = SchoolCards.ContactCard(s), about = SchoolCards.About(s), aboutLogoId = s.AboutLogoId ?? (s.UseSchoolLogoOnAbout ? s.LogoId : null) });
    }

    static async Task<IResult> Change(Store db, Guid id, long expected, HttpContext ctx, Func<Cat, Task<IResult?>> apply)
    {
        if (expected < 1) return Auth.Error(ctx, 400, field: "expectedVersion");
        await using var tx = await db.Database.BeginTransactionAsync();
        // Foreign keys from other cats' relationships only need a compatible key-share lock.
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM \"Cats\" WHERE \"Id\"={id} FOR NO KEY UPDATE");
        var cat = await WithRelations(db).SingleOrDefaultAsync(c => c.Id == id);
        if (cat == null) return Auth.Error(ctx, 404);
        if (cat.Version != expected) return Auth.Error(ctx, 409);
        var error = await apply(cat);
        if (error != null) return error;
        cat.Version++;
        cat.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        var response = await AdminView(db, cat, ctx.RequestAborted);
        await tx.CommitAsync();
        return Results.Ok(response);
    }

    static bool TextOk(string? value, int max) => value != null && !value.Contains('\0') &&
        !value.Contains('<') && !value.Contains('>') && value.EnumerateRunes().Count() <= max;

    static async Task<IResult?> Validate(Store db, Draft? d, HttpContext ctx)
    {
        var error = await ValidateDraft(db, d, ctx.RequestAborted);
        return error is { } invalid ? Auth.Error(ctx, 400, title: invalid.Title, field: invalid.Field) : null;
    }

    static async Task<(string Field, string Title)?> ValidateDraft(Store db, Draft? d, CancellationToken ct = default)
    {
        static (string, string) Bad(string field, string title) => (field, title);
        if (d == null || !TextOk(d.Name, 40)) return Bad("name", "主名需为 40 字以内的纯文本");
        if (!TextOk(d.Bio, 2000)) return Bad("bio", "简介需为 2000 字以内的纯文本");
        if (!TextOk(d.Marks, 200)) return Bad("marks", "辨认特征需为 200 字以内的纯文本");
        if (!TextOk(d.Location ?? "", 200)) return Bad("location", "出没地点需为 200 字以内的纯文本");
        if (!CatGender.IsValid(d.Gender)) return Bad("gender", "请选择公、母或未知，也可留空");
        if (!CatNeuterStatus.IsValid(d.NeuterStatus)) return Bad("neuterStatus", "请选择已绝育、未绝育或未知");
        if (!TextOk(d.Notes?.Trim() ?? "", 500)) return Bad("notes", "备注需为 500 字以内的纯文本");
        if (!TextOk(d.Temperament ?? "", 200)) return Bad("temperament", "性格需为 200 字以内的纯文本");
        if (!CatLifeStatus.IsValid(d.LifeStatus)) return Bad("lifeStatus", "猫咪状态无效");
        if (d.Adoptable && !CatLifeStatus.AllowsAdoption(d.LifeStatus))
            return Bad("adoptable", "送养或离世的猫咪不可标记为待领养");
        if (!TextOk(d.StatusNote ?? "", 200)) return Bad("statusNote", "状态补充说明需为 200 字以内的纯文本");
        if (d.CustomFields == null || d.CustomFields.Length > 12 ||
            d.CustomFields.Any(f => f == null || !TextOk(f.Label, 40) || Search(f.Label) == "" || !TextOk(f.Value, 500)) ||
            d.CustomFields.Select(f => Search(f.Label)).Distinct().Count() != d.CustomFields.Length)
            return Bad("customFields", "最多 12 个自定义字段，名称不超过 40 字、不可为空或重复，内容不超过 500 字");
        if (d.Aliases == null || d.Aliases.Length > 12 || d.Aliases.Any(s => !TextOk(s, 40) || Search(s) == "") ||
            d.Aliases.Select(Search).Distinct().Count() != d.Aliases.Length)
            return Bad("aliases", "别名不可为空或重复，最多 12 个，每个最多 40 字");
        if (d.CampusId != null && !await db.Campuses.AnyAsync(c => c.Id == d.CampusId, ct)) return Bad("campusId", "校区不存在");
        if (d.CoatColor != null && (!TextOk(d.CoatColor, 40) || !await db.Coats.AnyAsync(c => c.Code == d.CoatColor, ct)))
            return Bad("coatColor", "花色无效");
        if (d.PhotoIds == null || d.PhotoIds.Length > 12 ||
            await db.Assets.CountAsync(a => a.Purpose == "cat" && d.PhotoIds.Contains(a.Id), ct) != d.PhotoIds.Length)
            return Bad("photoIds", "请使用最多 12 张不重复且已处理的猫照");
        return null;
    }

    static Revision Copy(Draft d, Guid actor)
    {
        var r = new Revision
        {
            Author = actor,
            Name = d.Name.Trim(),
            SearchName = Search(d.Name),
            CampusId = d.CampusId,
            CoatColor = d.CoatColor,
            Aliases = d.Aliases.Select(s => s.Trim()).ToArray(),
            SearchAliases = d.Aliases.Select(Search).ToArray(),
            Marks = d.Marks,
            Bio = d.Bio,
            Location = string.IsNullOrWhiteSpace(d.Location) ? null : d.Location.Trim(),
            Gender = d.Gender,
            Adoptable = d.Adoptable,
            NeuterStatus = d.NeuterStatus,
            NeuterDate = d.NeuterStatus == CatNeuterStatus.Neutered ? d.NeuterDate : null,
            Notes = string.IsNullOrWhiteSpace(d.Notes) ? null : d.Notes.Trim(),
            Temperament = string.IsNullOrWhiteSpace(d.Temperament) ? null : d.Temperament.Trim(),
            LifeStatus = d.LifeStatus,
            StatusDate = d.LifeStatus == CatLifeStatus.Healthy ? null : d.StatusDate,
            StatusNote = d.LifeStatus == CatLifeStatus.Healthy || string.IsNullOrWhiteSpace(d.StatusNote) ? null : d.StatusNote.Trim(),
            CustomFieldsJson = JsonSerializer.Serialize(d.CustomFields.Select(f => new CustomField(f.Label.Trim(), f.Value.Trim())))
        };
        r.Photos = d.PhotoIds.Select((id, i) => new Photo(r.Id, id, i)).ToList();
        r.Relations = (d.Relations ?? []).Select(link =>
            new CatRelation(r.Id, link.TargetCatId, link.Type, link.ReverseType,
                link.Type == "custom" ? link.Label?.Trim() : null,
                link.Type == "custom" && !string.IsNullOrWhiteSpace(link.ReverseLabel) ? link.ReverseLabel.Trim() : null))
            .ToList();
        return r;
    }

    static async Task<IResult?> Save(Store db, Cat cat, Draft d, HttpContext ctx)
    {
        if (d?.CampusId is Guid campus)
            await db.Database.ExecuteSqlAsync($"UPDATE \"Campuses\" SET \"EverUsed\"=true WHERE \"Id\"={campus}");
        var error = await Validate(db, d, ctx);
        if (error != null) return error;
        var current = cat.Revisions.SingleOrDefault(r => r.PublishedAt == null)
            ?? cat.Revisions.Single(r => r.Live);
        var previous = Editable(current).Relations!;
        var relations = d!.Relations ?? previous;
        if (!relations.OrderBy(link => link?.TargetCatId).SequenceEqual(previous))
        {
            var relationError = await ValidateRelations(db, cat.Id, relations, ctx);
            if (relationError != null) return relationError;
        }
        if (cat.Revisions.SingleOrDefault(r => r.PublishedAt == null) is Revision old)
        {
            cat.Revisions.Remove(old);
            db.Remove(old);
            await db.SaveChangesAsync();
        }
        var draft = Copy(d with { Relations = relations }, Actor(ctx));
        cat.Revisions.Add(draft);
        if (draft.Temperament is string temperament) await RememberTemperament(db, temperament, ctx.RequestAborted);
        return null;
    }

    static Task<int> RememberTemperament(Store db, string temperament, CancellationToken ct = default) =>
        db.Database.ExecuteSqlAsync($"""
            INSERT INTO "TemperamentOptions" ("Value") VALUES ({temperament}) ON CONFLICT ("Value") DO NOTHING
            """, ct);
}
