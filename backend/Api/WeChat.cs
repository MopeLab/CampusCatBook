using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;

public class WeChatExchange(HttpClient client, IConfiguration config)
{
    record Response(string? OpenId, int ErrCode);
    public virtual async Task<string?> Exchange(string code, CancellationToken ct)
    {
        var url = QueryHelpers.AddQueryString("https://api.weixin.qq.com/sns/jscode2session",
            new Dictionary<string, string?>
            {
                ["appid"] = config["WeChat:AppId"], ["secret"] = config["WeChat:Secret"],
                ["js_code"] = code, ["grant_type"] = "authorization_code"
            });
        var result = await client.GetFromJsonAsync<Response>(url, ct);
        return result is { ErrCode: 0 } ? result.OpenId : null;
    }
}

public static class WeChat
{
    public const string Scheme = "WeChat";
    public static string Provider(IConfiguration config) => "WeChat:" + config["WeChat:AppId"];
    public static bool Valid(string? id) => id is { Length: >= 16 and <= 128 } &&
        id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');

    public record Request(string Code, bool IdentifyOnly = false);
    record Ticket(Guid Id, string OpenId, string Stamp);
    static ITimeLimitedDataProtector Protector(HttpContext ctx) =>
        ctx.RequestServices.GetRequiredService<IDataProtectionProvider>()
            .CreateProtector("mini-editor.v1", Provider(ctx.RequestServices.GetRequiredService<IConfiguration>()))
            .ToTimeLimitedDataProtector();

    static Task<Ticket?> Resolve(Store db, IConfiguration config, string openId, CancellationToken ct)
    {
        var provider = Provider(config);
        var now = DateTimeOffset.UtcNow;
        return (from login in db.UserLogins
                join user in db.Users on login.UserId equals user.Id
                join membership in db.UserRoles on user.Id equals membership.UserId
                join role in db.Roles on membership.RoleId equals role.Id
                where login.LoginProvider == provider && login.ProviderKey == openId &&
                    (role.Name == "Editor" || role.Name == "Admin") &&
                    !EF.Property<bool>(user, "Disabled") && user.SecurityStamp != null &&
                    (!user.LockoutEnabled || user.LockoutEnd == null || user.LockoutEnd <= now)
                select new Ticket(user.Id, openId, user.SecurityStamp!)).FirstOrDefaultAsync(ct);
    }

    public static async Task<IResult> Login(Request input, HttpContext ctx, IConfiguration config,
        Store db, WeChatExchange service, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(input.Code) || input.Code.Length > 256) return Auth.Error(ctx, 400);
        if (string.IsNullOrWhiteSpace(config["WeChat:AppId"]) || string.IsNullOrWhiteSpace(config["WeChat:Secret"]))
            return Auth.Error(ctx, 503, title: "学校暂未配置微信登录");
        string? id;
        try { id = await service.Exchange(input.Code, ct); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException)
        { return Auth.Error(ctx, 503); }
        if (!Valid(id)) return Auth.Error(ctx, 401, title: "微信登录失败，请重试");
        if (input.IdentifyOnly) return Results.Ok(new { openId = id });
        var ticket = await Resolve(db, config, id!, ct);
        if (ticket == null) return Results.NoContent();
        const int expiresIn = 3600;
        var token = Protector(ctx).Protect(JsonSerializer.Serialize(ticket), TimeSpan.FromSeconds(expiresIn));
        return Results.Ok(new { token, userId = ticket.Id, expiresIn });
    }

    // Only these editorial endpoints accept a bearer. Never fall back to a browser cookie on failure.
    public static async Task Authenticate(HttpContext ctx, RequestDelegate next)
    {
        var header = ctx.Request.Headers.Authorization.ToString();
        var path = ctx.Request.Path;
        if (!header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ||
            !(path.StartsWithSegments("/api/v1/admin/cats") || path.StartsWithSegments("/api/v1/admin/media") ||
              path.StartsWithSegments("/api/v1/admin/submissions") || path.StartsWithSegments("/api/v1/admin/school-cards")))
        {
            await next(ctx);
            return;
        }
        Ticket? ticket;
        try { ticket = JsonSerializer.Deserialize<Ticket>(Protector(ctx).Unprotect(header[7..])); }
        catch (CryptographicException) { ticket = null; }
        var services = ctx.RequestServices;
        if (ticket == null || ticket != await Resolve(services.GetRequiredService<Store>(),
            services.GetRequiredService<IConfiguration>(), ticket.OpenId, ctx.RequestAborted))
        {
            await Auth.Error(ctx, 401).ExecuteAsync(ctx);
            return;
        }
        ctx.User = new ClaimsPrincipal(new ClaimsIdentity(new[] {
            new Claim(ClaimTypes.NameIdentifier, ticket.Id.ToString()), new Claim(ClaimTypes.Role, "Editor")
        }, Scheme));
        await next(ctx);
    }
}
