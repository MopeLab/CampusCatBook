using System.Text.RegularExpressions;
using AlibabaCloud.OSS.V2;
using AlibabaCloud.OSS.V2.Credentials;
using AlibabaCloud.OSS.V2.Models;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.EntityFrameworkCore;

internal interface IImageProvider
{
    Task Write(Guid id, string folder, CancellationToken ct);
    Task<bool> Exists(Guid id, string file, CancellationToken ct);
    IResult Read(Guid id, string file, string contentType, string cacheControl, HttpContext ctx);
    string? SignedUrl(Guid id, string file, string cacheControl);
}

internal sealed class LocalImages(Storage storage) : IImageProvider
{
    string PathFor(Guid id, string file) => Path.Combine(storage.Root, id.ToString("N"), file);

    public Task Write(Guid id, string folder, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        Directory.Move(folder, Path.Combine(storage.Root, id.ToString("N")));
        return Task.CompletedTask;
    }

    public Task<bool> Exists(Guid id, string file, CancellationToken ct) =>
        Task.FromResult(File.Exists(PathFor(id, file)));

    public IResult Read(Guid id, string file, string contentType, string cacheControl, HttpContext ctx)
    {
        var path = file == Media.DefaultCoverFile ? Media.BundledCover : PathFor(id, file);
        if (!File.Exists(path)) return Auth.Error(ctx, 503);
        ctx.Response.Headers.CacheControl = cacheControl;
        return Results.File(path, contentType);
    }

    public string? SignedUrl(Guid id, string file, string cacheControl) => null;
}

internal sealed class ImageStorage(Storage storage, IConfiguration configuration) : IDisposable
{
    public const string Local = "local";
    public const string Oss = "oss";
    public const int DefaultCacheSeconds = 300;
    public const int MaxCacheSeconds = 3600;
    readonly LocalImages local = new(storage);
    readonly Lazy<OssImages?> oss = new(() => OssImages.Create(configuration));

    public bool OssConfigured => oss.Value != null;
    public IImageProvider? Select(string provider) => provider == Oss ? oss.Value : local;
    public Task PrepareOss(CancellationToken ct) => oss.Value!.EnsureDefaultCover(ct);

    public static async Task<Settings> CurrentForWrite(Store db, CancellationToken ct)
    {
        // Called in a transaction so switching cannot race a write to the previous provider.
        await db.Database.ExecuteSqlRawAsync("SELECT 1 FROM \"Settings\" FOR SHARE", ct);
        return await db.Set<Settings>().AsNoTracking().SingleAsync(ct);
    }

    public static string CacheControl(Settings settings, bool staff = false) =>
        !staff && settings.ImageCacheEnabled ? $"private, max-age={settings.ImageCacheSeconds}" : "no-store";

    public void Dispose()
    {
        if (oss.IsValueCreated) oss.Value?.Dispose();
    }
}

internal sealed class OssImages(Client client, string bucket) : IImageProvider, IDisposable
{
    readonly MemoryCache links = new(new MemoryCacheOptions { SizeLimit = 4096 });

    public static OssImages? Create(IConfiguration config)
    {
        var bucket = config["ImageOss:Bucket"]?.Trim();
        var region = config["ImageOss:Region"]?.Trim();
        var id = config["ImageOss:AccessKeyId"];
        var secret = config["ImageOss:AccessKeySecret"];
        if (bucket == null || !Regex.IsMatch(bucket, @"\A[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\z")
            || region == null || !Regex.IsMatch(region, @"\A[a-z0-9]+(?:-[a-z0-9]+)+\z")
            || string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(secret)) return null;

        var options = Configuration.LoadDefault();
        options.Region = region;
        options.Endpoint = $"https://oss-{region}.aliyuncs.com";
        if (config["ImageOss:CustomDomain"]?.Trim() is { Length: > 0 } domain)
        {
            if (Uri.CheckHostName(domain) != UriHostNameType.Dns) return null;
            options.Endpoint = "https://" + domain;
            options.UseCName = true;
        }
        options.ConnectTimeout = TimeSpan.FromSeconds(5);
        options.ReadWriteTimeout = TimeSpan.FromSeconds(15);
        options.RetryMaxAttempts = 2;
        options.CredentialsProvider = new StaticCredentialsProvider(id, secret);
        return new(new Client(options), bucket);
    }

    static string Key(Guid id, string file) => id.ToString("N") + "/" + file;

    async Task Put(Guid id, string file, string path, CancellationToken ct)
    {
        await using var stream = File.OpenRead(path);
        await client.PutObjectAsync(new PutObjectRequest
        {
            Bucket = bucket, Key = Key(id, file), Body = stream,
            ContentType = file.EndsWith(".png", StringComparison.Ordinal) ? "image/png" : "image/jpeg",
            CacheControl = "no-store"
        }, cancellationToken: ct);
    }

    public async Task Write(Guid id, string folder, CancellationToken ct)
    {
        var files = Directory.GetFiles(folder);
        try
        {
            foreach (var path in files) await Put(id, Path.GetFileName(path), path, ct);
        }
        catch
        {
            // A failed PUT may have reached OSS. These keys belong only to this unregistered upload.
            using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            foreach (var path in files)
            {
                try
                {
                    await client.DeleteObjectAsync(new DeleteObjectRequest
                    {
                        Bucket = bucket, Key = Key(id, Path.GetFileName(path))
                    }, cancellationToken: cleanup.Token);
                }
                catch (Exception) { }
            }
            throw;
        }
    }

    public async Task<bool> Exists(Guid id, string file, CancellationToken ct) =>
        await client.IsObjectExistAsync(bucket, Key(id, file), cancellationToken: ct);

    public async Task EnsureDefaultCover(CancellationToken ct)
    {
        if (!await Exists(Media.DefaultCoverId, Media.DefaultCoverFile, ct))
            await Put(Media.DefaultCoverId, Media.DefaultCoverFile, Media.BundledCover, ct);
    }

    public string SignedUrl(Guid id, string file, string cacheControl)
    {
        var key = Key(id, file);
        // Stable URLs let browsers reuse their cached OSS response across visits.
        return links.GetOrCreate((key, cacheControl), entry =>
        {
            var allowCache = cacheControl != "no-store";
            entry.Size = 1;
            entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(allowCache ? 9 : 1);
            return client.Presign(new GetObjectRequest
            {
                Bucket = bucket, Key = key, ResponseCacheControl = cacheControl
            }, DateTime.UtcNow.AddMinutes(allowCache ? 10 : 2)).Url;
        })!;
    }

    public IResult Read(Guid id, string file, string contentType, string cacheControl, HttpContext ctx) =>
        Results.Redirect(SignedUrl(id, file, cacheControl), preserveMethod: true);

    public void Dispose()
    {
        links.Dispose();
        client.Dispose();
    }
}
