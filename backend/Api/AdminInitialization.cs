using System.Security.Cryptography;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using User = Microsoft.AspNetCore.Identity.IdentityUser<System.Guid>;

public static class AdminInitialization
{
    public static async Task Run(IServiceProvider services, bool force = false)
    {
        const string username = "admin";
        await using var scope = services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<Store>();
        var roles = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<Guid>>>();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
        await using var tx = await db.Database.BeginTransactionAsync();
        // Serialize initialization with other account writes.
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(71801)");
        var adminRole = await roles.FindByNameAsync("Admin");
        if (!force && adminRole != null && await db.UserRoles.AnyAsync(ur => ur.RoleId == adminRole.Id)) return;

        if (adminRole == null) RequireSuccess(await roles.CreateAsync(new("Admin")));
        if (!await roles.RoleExistsAsync("Editor")) RequireSuccess(await roles.CreateAsync(new("Editor")));

        var password = GeneratePassword();
        var user = await users.FindByNameAsync(username);
        if (user == null)
        {
            user = new User { UserName = username };
            RequireSuccess(await users.CreateAsync(user, password));
        }
        else
        {
            // A recovery reset must also remove alternative credentials.
            db.UserLogins.RemoveRange(db.UserLogins.Where(l => l.UserId == user.Id && l.LoginProvider.StartsWith("WeChat:")));
            user.AccessFailedCount = 0;
            user.LockoutEnd = null;
            var entry = db.Entry(user);
            entry.Property<bool>("Disabled").CurrentValue = false;
            entry.Property<long>("AccountVersion").CurrentValue++;
            var token = await users.GeneratePasswordResetTokenAsync(user);
            RequireSuccess(await users.ResetPasswordAsync(user, token, password));
            if (await users.IsInRoleAsync(user, "Editor"))
                RequireSuccess(await users.RemoveFromRoleAsync(user, "Editor"));
        }
        if (!await users.IsInRoleAsync(user, "Admin"))
            RequireSuccess(await users.AddToRoleAsync(user, "Admin"));

        await tx.CommitAsync();
        scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger(nameof(AdminInitialization))
            .LogWarning("管理员初始化完成。用户名 {Username}，密码 {Password}", username, password);
    }

    private static string GeneratePassword()
    {
        const string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
        string password;
        do
        {
            password = RandomNumberGenerator.GetString(alphabet, 12);
        } while (!password.Any(char.IsUpper) || !password.Any(char.IsLower) || !password.Any(char.IsDigit));
        return password;
    }

    private static void RequireSuccess(IdentityResult result)
    {
        if (!result.Succeeded)
            throw new InvalidOperationException("管理员初始化失败。" + string.Join(", ", result.Errors.Select(e => e.Code)));
    }
}
