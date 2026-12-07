using Microsoft.EntityFrameworkCore;

internal static class ImageSettings
{
    internal sealed record Input(long ExpectedVersion, string Provider, bool CacheEnabled, int CacheSeconds);

    static object View(Settings settings, ImageStorage images) => new
    {
        settings.Version,
        provider = settings.ImageProvider,
        cacheEnabled = settings.ImageCacheEnabled,
        cacheSeconds = settings.ImageCacheSeconds,
        ossConfigured = images.OssConfigured
    };

    public static async Task<object> Read(Store db, ImageStorage images, CancellationToken ct) =>
        View(await db.Set<Settings>().AsNoTracking().SingleAsync(ct), images);

    public static async Task<IResult> Update(Input input, Store db, ImageStorage images, HttpContext ctx, ILoggerFactory logs)
    {
        if (input.Provider is not (ImageStorage.Local or ImageStorage.Oss))
            return Auth.Error(ctx, 400, field: "provider");
        if (input.CacheSeconds is < 1 or > ImageStorage.MaxCacheSeconds)
            return Auth.Error(ctx, 400, title: "缓存周期须在 1 到 3600 秒之间", field: "cacheSeconds");
        if (input.Provider == ImageStorage.Oss && !images.OssConfigured)
            return Auth.Error(ctx, 400, title: "请先在服务端配置阿里云 OSS", field: "provider");

        var ct = ctx.RequestAborted;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlRawAsync("SELECT 1 FROM \"Settings\" FOR UPDATE", ct);
        var settings = await db.Set<Settings>().SingleAsync(ct);
        if (settings.Version != input.ExpectedVersion)
            return Auth.Error(ctx, 409, title: "设置已更新，请核对最新版本");

        if (input.Provider == ImageStorage.Oss && settings.ImageProvider != ImageStorage.Oss)
        {
            try { await images.PrepareOss(ct); }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                logs.CreateLogger("ImageStorage").LogWarning("OSS setup failed ({Kind})", ex.GetType().Name);
                return Auth.Error(ctx, 503, "image_provider_unavailable", "无法访问 OSS，请检查 Bucket、地域和凭据");
            }
        }

        var next = settings with
        {
            Version = settings.Version + 1,
            ImageProvider = input.Provider,
            ImageCacheEnabled = input.CacheEnabled,
            ImageCacheSeconds = input.CacheSeconds
        };
        db.Entry(settings).CurrentValues.SetValues(next);
        db.Add(new Audit(Guid.NewGuid(), Guid.Empty, Catalog.Actor(ctx), "image_settings.update", next.Version, DateTime.UtcNow));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Ok(View(next, images));
    }
}
