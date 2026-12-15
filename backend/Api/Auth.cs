using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using User = Microsoft.AspNetCore.Identity.IdentityUser<System.Guid>;

public static class Auth
{
    public const int MinPasswordLength = 8;
    public const int MaxPasswordLength = 256;

    public static IResult Error(HttpContext ctx, int status, string? code = null, string? title = null, string? field = null)
    {
        var (key, message) = status switch
        {
            400 or 415 => ("validation_failed", "请检查输入内容"),
            401 => ("unauthenticated", "请重新登录"),
            403 => ("forbidden", "没有操作权限"),
            404 => ("not_found", "档案暂不可见"),
            409 => ("version_conflict", "档案已更新，请核对最新版本"),
            413 => ("file_too_large", "文件过大"),
            429 => ("rate_limited", "操作过于频繁，请稍后重试"),
            503 => ("unavailable", "服务暂不可用"),
            _ => ("internal_error", "请求失败")
        };
        var errors = new Dictionary<string, string[]>();
        if (field != null) errors[field] = [title ?? message];
        return Results.Json(new
        {
            type = "about:blank",
            status,
            code = code ?? key,
            title = title ?? message,
            traceId = ctx.TraceIdentifier,
            errors
        }, contentType: "application/problem+json", statusCode: status);
    }

    private static void Secure(CookieBuilder cookie, string name)
    {
        cookie.Name = "__Host-" + name;
        cookie.Path = "/";
        cookie.HttpOnly = true;
        cookie.SameSite = SameSiteMode.Strict;
        cookie.SecurePolicy = CookieSecurePolicy.Always;
    }

    public static void Configure(IServiceCollection services)
    {
        services.AddHttpClient<WeChatExchange>(client => client.Timeout = TimeSpan.FromSeconds(6))
            .RemoveAllLoggers().ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
        services.AddIdentity<User, IdentityRole<Guid>>(o =>
        {
            o.Password.RequiredLength = MinPasswordLength;
            o.Password.RequireNonAlphanumeric = false;
        }).AddEntityFrameworkStores<Store>().AddDefaultTokenProviders();
        services.ConfigureApplicationCookie(o =>
        {
            Secure(o.Cookie, "session");
            o.ExpireTimeSpan = TimeSpan.FromHours(8);
            o.Events.OnRedirectToLogin = c => Error(c.HttpContext, 401).ExecuteAsync(c.HttpContext);
            o.Events.OnRedirectToAccessDenied = c => Error(c.HttpContext, 403).ExecuteAsync(c.HttpContext);
        });
        services.Configure<SecurityStampValidatorOptions>(o => o.ValidationInterval = TimeSpan.Zero);
        services.AddAuthorizationBuilder().AddPolicy("owner", p => p.RequireRole("Admin")).AddPolicy("staff", p => p.RequireRole("Admin", "Editor"));
        services.AddAntiforgery(o => { Secure(o.Cookie, "csrf"); o.HeaderName = "X-CSRF"; });
        services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = 429;
            foreach (var policy in new[] { "login", "upload", "wechat", "visitor-photo", "submit" })
                o.AddFixedWindowLimiter(policy, l => { l.Window = TimeSpan.FromMinutes(1); l.PermitLimit = 30; });
        });
    }

    public record Login(string Username, string Password);

    public static RouteGroupBuilder Map(WebApplication app)
    {
        app.Use(async (ctx, next) =>
        {
            ctx.Response.OnStarting(() =>
            {
                if (ctx.Response.StatusCode >= 400 || !ctx.Response.Headers.ContainsKey("Cache-Control"))
                    ctx.Response.Headers.CacheControl = ctx.Request.Path == "/api/v1/config" ? "no-cache" : "no-store";
                ctx.Response.Headers.XContentTypeOptions = "nosniff";
                return Task.CompletedTask;
            });
            try { await next(); }
            catch (BadHttpRequestException ex) when (!ctx.Response.HasStarted)
            { await Error(ctx, ex.StatusCode).ExecuteAsync(ctx); }
            catch (Exception ex) when (!ctx.Response.HasStarted && !ctx.RequestAborted.IsCancellationRequested)
            {
                app.Logger.LogError("Request {Trace} failed ({Kind})", ctx.TraceIdentifier, ex.GetType().Name);
                await Error(ctx, 500).ExecuteAsync(ctx);
            }
        });
        app.UseStatusCodePages(c => Error(c.HttpContext, c.HttpContext.Response.StatusCode).ExecuteAsync(c.HttpContext));
        app.UseAuthentication();
        app.MapPost("/api/v1/wechat/login", WeChat.Login).RequireRateLimiting("wechat");
        app.Use(WeChat.Authenticate);
        app.UseAuthorization();
        app.UseRateLimiter();
        app.Use(async (ctx, next) =>
        {
            if (ctx.User.Identity?.AuthenticationType != WeChat.Scheme && ctx.Request.Path.StartsWithSegments("/api/v1/admin") &&
                !HttpMethods.IsGet(ctx.Request.Method) && !HttpMethods.IsHead(ctx.Request.Method) &&
                (!ctx.Request.Headers.ContainsKey("X-CSRF") ||
                 !await ctx.RequestServices.GetRequiredService<IAntiforgery>().IsRequestValidAsync(ctx)))
            {
                await Error(ctx, 403, "invalid_csrf", "请刷新页面后重试").ExecuteAsync(ctx);
                return;
            }
            await next();
        });
        var admin = app.MapGroup("/api/v1/admin").RequireAuthorization("staff");
        admin.MapGet("/auth/csrf", (HttpContext c, IAntiforgery csrf) =>
            new { token = csrf.GetAndStoreTokens(c).RequestToken }).AllowAnonymous();
        admin.MapPost("/auth/login", async (Login input, HttpContext c, Store db, SignInManager<User> sign) =>
        {
            if (string.IsNullOrWhiteSpace(input.Username) || string.IsNullOrEmpty(input.Password)
                || input.Username.Length > 256 || input.Password.Length > MaxPasswordLength) return Error(c, 400);
            var user = await sign.UserManager.FindByNameAsync(input.Username);
            var ok = user != null && !db.Entry(user).Property<bool>("Disabled").CurrentValue &&
                (await sign.PasswordSignInAsync(user, input.Password, false, true)).Succeeded;
            return ok ? Results.NoContent() : Error(c, 401, title: "账号或密码错误，或账号暂时锁定");
        }).AllowAnonymous().RequireRateLimiting("login");
        admin.MapGet("/auth/me", (HttpContext c) => new { username = c.User.Identity!.Name, isAdmin = c.User.IsInRole("Admin") });
        admin.MapPost("/auth/logout", async (SignInManager<User> sign) =>
        {
            await sign.SignOutAsync();
            return Results.NoContent();
        });
        Accounts.Map(admin);
        return admin;
    }
}
