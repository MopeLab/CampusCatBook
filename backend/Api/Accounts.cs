using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using User = Microsoft.AspNetCore.Identity.IdentityUser<System.Guid>;

public static class Accounts
{
    public record Create(string Username, string Password, string Role);
    public record Update(long ExpectedVersion, string Role, bool Enabled);
    public record PasswordChange(string CurrentPassword, string NewPassword);
    static bool ValidRole(string role) => role is "Admin" or "Editor";
    static bool PasswordOk(string? s) => s is { Length: >= Auth.MinPasswordLength and <= Auth.MaxPasswordLength };

    public static void Map(RouteGroupBuilder staff)
    {
        staff.MapPost("/auth/change-password", ChangePassword).RequireRateLimiting("login");
        var owner = staff.MapGroup("").RequireAuthorization("owner");
        owner.MapGet("/users", (Store db) => Users(db).ToListAsync());
        owner.MapPost("/users", Add);
        owner.MapPut("/users/{id}", Edit);
        owner.MapGet("/audit-events", Events);
    }

    // Project only public account metadata, never hashes or stamps.
    record Account(Guid Id, string Username, string Role, bool Enabled, long Version);
    static IQueryable<Account> Users(Store db) =>
        from u in db.Users
        join ur in db.UserRoles on u.Id equals ur.UserId
        join r in db.Roles on ur.RoleId equals r.Id
        orderby u.UserName
        select new Account(u.Id, u.UserName!, r.Name!, !EF.Property<bool>(u, "Disabled"), EF.Property<long>(u, "AccountVersion"));

    static async Task Log(Store db, HttpContext ctx, User user, string action, bool created = false)
    {
        var version = db.Entry(user).Property<long>("AccountVersion");
        if (!created) version.CurrentValue++;
        db.Add(new Audit(Guid.NewGuid(), user.Id, Catalog.Actor(ctx), action, version.CurrentValue, DateTime.UtcNow));
        await db.SaveChangesAsync();
    }

    static async Task<IResult> Add(Store db, HttpContext ctx, UserManager<User> users, Create input)
    {
        if (!ValidRole(input.Role) || !PasswordOk(input.Password) || string.IsNullOrWhiteSpace(input.Username) ||
            input.Username.Length > 256 || input.Username.Contains('\0')) return Auth.Error(ctx, 400);
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(71801)");
        var user = new User { UserName = input.Username.Trim() };
        if (!(await users.CreateAsync(user, input.Password)).Succeeded || !(await users.AddToRoleAsync(user, input.Role)).Succeeded)
            return Auth.Error(ctx, 400, title: "账号重复、格式无效或密码强度不足");
        await Log(db, ctx, user, "user.create", true);
        await tx.CommitAsync();
        return Results.Json(new { id = user.Id }, statusCode: 201);
    }

    static async Task<IResult> Edit(Guid id, Update input, Store db, HttpContext ctx, UserManager<User> users)
    {
        if (!ValidRole(input.Role)) return Auth.Error(ctx, 400, field: "role");
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(71801)");
        var accounts = await Users(db).ToListAsync();
        var target = accounts.SingleOrDefault(u => u.Id == id);
        if (target == null) return Auth.Error(ctx, 404);
        if (input.ExpectedVersion != target.Version) return Auth.Error(ctx, 409, title: "账号已更新，请核对最新版本");
        if ((!input.Enabled || input.Role != "Admin") && !accounts.Any(u => u.Id != id && u.Role == "Admin" && u.Enabled))
            return Auth.Error(ctx, 409, "invalid_state", "请保留至少一位有效管理员");
        if (!accounts.Any(u => u.Id == Catalog.Actor(ctx) && u.Enabled && u.Role == "Admin")) return Auth.Error(ctx, 403);
        var user = await db.Users.SingleAsync(u => u.Id == id);
        await db.Entry(user).ReloadAsync();
        if (input.Role != target.Role && (!(await users.RemoveFromRoleAsync(user, target.Role)).Succeeded ||
            !(await users.AddToRoleAsync(user, input.Role)).Succeeded)) return Auth.Error(ctx, 409);
        db.Entry(user).Property<bool>("Disabled").CurrentValue = !input.Enabled;
        if (!(await users.UpdateSecurityStampAsync(user)).Succeeded) return Auth.Error(ctx, 409);
        await Log(db, ctx, user, input.Enabled ? "user.update" : "user.disable");
        await tx.CommitAsync();
        return Results.NoContent();
    }

    static async Task<IResult> ChangePassword(PasswordChange input, Store db, HttpContext ctx, SignInManager<User> sign)
    {
        if (!PasswordOk(input.NewPassword) || string.IsNullOrEmpty(input.CurrentPassword) || input.CurrentPassword.Length > Auth.MaxPasswordLength)
            return Auth.Error(ctx, 400);
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(71801)");
        var user = await sign.UserManager.GetUserAsync(ctx.User);
        if (user == null || !(await sign.UserManager.ChangePasswordAsync(user, input.CurrentPassword, input.NewPassword)).Succeeded)
            return Auth.Error(ctx, 400, title: "原密码错误或新密码强度不足");
        await Log(db, ctx, user, "user.password");
        await tx.CommitAsync();
        await sign.SignOutAsync();
        return Results.NoContent();
    }

    static async Task<IResult> Events(Store db, HttpContext ctx, Guid? objectId, DateTimeOffset? from, DateTimeOffset? until, int? offset)
    {
        if (from > until || offset < 0) return Auth.Error(ctx, 400);
        var q = db.Set<Audit>().AsNoTracking();
        if (objectId.HasValue) q = q.Where(a => a.ObjectId == objectId);
        if (from.HasValue) q = q.Where(a => a.Time >= from.Value.UtcDateTime);
        if (until.HasValue) q = q.Where(a => a.Time < until.Value.UtcDateTime);
        var rows = await q.OrderByDescending(a => a.Time).ThenByDescending(a => a.Id).Skip(offset ?? 0).Take(51)
            .Select(a => new
            {
                a.ObjectId,
                a.Time,
                a.Action,
                a.Version,
                a.Actor,
                username = db.Users.Where(u => u.Id == a.Actor).Select(u => u.UserName).FirstOrDefault()
            }).ToArrayAsync();
        return Results.Ok(new { items = rows.Take(50), hasMore = rows.Length > 50 });
    }
}
