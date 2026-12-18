using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

public record CampusInput(Guid? Id, string Name, bool Enabled);
public record SchoolInput(long ExpectedVersion, string SchoolName, string DisplayName, Guid? LogoId, string Theme, string PrimaryColor, CampusInput[] Campuses, string? AboutFooter = null);

public static partial class Catalog
{
    static void MapSchool(RouteGroupBuilder admin)
    {
        admin.MapGet("/campuses", (Store db) => db.Campuses.OrderBy(c => c.Position)
            .Select(c => new { c.Id, c.Name, c.Enabled }).ToListAsync());
        admin.MapGet("/settings", async (Store db) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead);
            return await School(db);
        }).RequireAuthorization("owner");
        admin.MapPut("/settings", UpdateSchool).RequireAuthorization("owner");
    }

    static async Task<object> School(Store db)
    {
        var s = await db.Set<Settings>().AsNoTracking().SingleAsync();
        var campuses = await db.Campuses.OrderBy(c => c.Position).Select(c => new
        {
            c.Id,
            c.Name,
            c.Enabled,
            used = EF.Property<bool>(c, "EverUsed") || db.Revisions.Any(r => r.CampusId == c.Id),
            published = db.Revisions.Count(r => r.Live && r.CampusId == c.Id)
        }).ToListAsync();
        return new { s.Version, s.SchoolName, s.DisplayName, s.AboutFooter, s.LogoId, s.Theme, s.PrimaryColor, campuses };
    }

    static async Task<IResult> UpdateSchool(SchoolInput input, Store db, ImageStorage images, HttpContext ctx)
    {
        bool NameOk(string? s, int limit) => TextOk(s, limit) && Search(s!).Length > 0;
        if (!NameOk(input.SchoolName, 100) || !NameOk(input.DisplayName, 40) || input.Theme is not ("default" or "warm") ||
           !Regex.IsMatch(input.PrimaryColor ?? "", @"\A#[0-9a-fA-F]{6}\z"))
            return Auth.Error(ctx, 400, title: "请检查学校名称、图鉴名、主题和主色");
        var footer = input.AboutFooter?.ReplaceLineEndings("\n").Trim();
        if (footer != null && (footer.EnumerateRunes().Count() > 300 || footer.Any(c => char.IsControl(c) && c != '\n')))
            return Auth.Error(ctx, 400, title: "关于页底部说明最多 300 字，请检查特殊字符", field: "aboutFooter");
        if (input.Campuses == null || input.Campuses.Length > 100 || input.Campuses.Any(c => !NameOk(c?.Name, 40)) ||
            input.Campuses.Select(c => Search(c.Name)).Distinct().Count() != input.Campuses.Length)
            return Auth.Error(ctx, 400, title: "校区名称须唯一，每个最多 40 字", field: "campuses");

        await using var tx = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlRawAsync("SELECT 1 FROM \"Settings\" FOR UPDATE");
        var settings = await db.Set<Settings>().SingleAsync();
        if (settings.Version != input.ExpectedVersion) return Auth.Error(ctx, 409, title: "设置已更新，请核对最新版本");
        if (input.LogoId is Guid logo && logo != settings.LogoId)
        {
            if (!await db.Assets.AnyAsync(a => a.Id == logo && a.Purpose == "logo") ||
                !await Media.LogoReady(images.LocalStore, logo, ctx.RequestAborted))
                return Auth.Error(ctx, 400, field: "logoId");
        }
        await db.Database.ExecuteSqlRawAsync("SELECT 1 FROM \"Campuses\" ORDER BY \"Id\" FOR UPDATE");
        var existing = await db.Campuses.ToDictionaryAsync(c => c.Id);
        var ids = input.Campuses.Where(c => c.Id.HasValue).Select(c => c.Id!.Value).ToList();
        if (ids.Distinct().Count() != ids.Count || ids.Any(id => !existing.ContainsKey(id))) return Auth.Error(ctx, 400, field: "campuses");

        long version = settings.Version + 1;
        void AuditChange(Guid id, string action) => db.Add(new Audit(Guid.NewGuid(), id, Actor(ctx), action, version, DateTime.UtcNow));
        var desired = input.Campuses.Select((c, i) => new Campus(c.Id ?? Guid.NewGuid(), c.Name.Trim(), Search(c.Name), c.Enabled, i)).ToDictionary(c => c.Id);
        foreach (var old in existing.Values)
        {
            if (!desired.TryGetValue(old.Id, out var next))
            {
                if (db.Entry(old).Property<bool>("EverUsed").CurrentValue || await db.Revisions.AnyAsync(r => r.CampusId == old.Id))
                    return Auth.Error(ctx, 409, "campus_in_use", "曾被引用的校区只能停用");
                db.Remove(old);
                AuditChange(old.Id, "campus.delete");
            }
            else if (old != next)
            {
                if (!next.Enabled && await db.Revisions.AnyAsync(r => r.Live && r.CampusId == old.Id))
                    return Auth.Error(ctx, 409, "campus_in_use", "请先将该校区的公开档案迁出并重新发布");
                // Free unique names before applying a possible swap.
                db.Entry(old).Property(c => c.SearchName).CurrentValue = "reserved:" + Guid.NewGuid();
                AuditChange(old.Id, "campus.update");
            }
        }
        await db.SaveChangesAsync();
        foreach (var campus in desired.Values)
        {
            if (existing.TryGetValue(campus.Id, out var old)) db.Entry(old).CurrentValues.SetValues(campus);
            else { db.Add(campus); AuditChange(campus.Id, "campus.create"); }
        }
        db.Entry(settings).CurrentValues.SetValues(settings with
        {
            Version = version,
            SchoolName = input.SchoolName.Trim(),
            DisplayName = input.DisplayName.Trim(),
            AboutFooter = footer ?? settings.AboutFooter,
            LogoId = input.LogoId,
            Theme = input.Theme,
            PrimaryColor = input.PrimaryColor!
        });
        AuditChange(Guid.Empty, "settings.update");
        await db.SaveChangesAsync();
        var result = await School(db);
        await tx.CommitAsync();
        return Results.Ok(result);
    }
}
