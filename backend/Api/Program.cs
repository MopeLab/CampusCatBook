using Microsoft.EntityFrameworkCore;
using Npgsql;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Logging.Console;
using System.Net;

var command = args.FirstOrDefault();
if (command == "probe")
{
    using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(6) };
    Environment.ExitCode = (await client.GetAsync("http://127.0.0.1:8080/health/ready")).IsSuccessStatusCode ? 0 : 1;
    return;
}
var builder = WebApplication.CreateBuilder(command is "migrate" or "init-admin" or "import-serverless" ? [] : args);
if (command == "import-serverless")
{
    builder.Logging.AddFilter("Microsoft", LogLevel.Warning);
    builder.Services.Configure<ConsoleLoggerOptions>(options => options.LogToStandardErrorThreshold = LogLevel.Trace);
}
builder.Services.AddDbContext<Store>((services, options) =>
{
    var config = services.GetRequiredService<IConfiguration>();
    var connection = new NpgsqlConnectionStringBuilder(config.GetConnectionString("Db")
        ?? "Host=127.0.0.1;Port=55432;Database=cats;Username=cats;Timeout=5");
    if (config["DB_PASSWORD"] is string password) connection.Password = password;
    options.UseNpgsql(connection.ConnectionString);
});
builder.Services.AddSingleton<Submissions.Pending>();
builder.Services.AddSingleton<Storage>();
builder.Services.AddSingleton<ImageStorage>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<Catalog.TodaySelection>();
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 11 * 1024 * 1024);
if (builder.Configuration["KeyRoot"] is string keys)
    builder.Services.AddDataProtection().SetApplicationName("CampusCatBook").PersistKeysToFileSystem(new DirectoryInfo(keys));
Auth.Configure(builder.Services);
var app = builder.Build();
if (command == "import-serverless")
{
    Environment.ExitCode = await Catalog.ImportServerless(app.Services, args[1..]);
    return;
}
await using (var scope = app.Services.CreateAsyncScope())
{
    await scope.ServiceProvider.GetRequiredService<Store>().Database.MigrateAsync();
}
if (command == "migrate") return;
await AdminInitialization.Run(app.Services, force: command == "init-admin");
if (command == "init-admin") return;

if (app.Configuration["ProxyAddress"] is string proxy)
{
    var forwarding = new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedProto };
    forwarding.KnownIPNetworks.Clear();
    forwarding.KnownProxies.Clear();
    forwarding.KnownProxies.Add(IPAddress.Parse(proxy));
    app.UseForwardedHeaders(forwarding);
}
var admin = Auth.Map(app);
Catalog.Map(app, admin);
Media.Map(app, admin);
Submissions.Map(app, admin);

app.MapGet("/health/live", () => Results.Ok());
app.MapGet("/health/ready", async (Store db, Storage storage, CancellationToken ct) =>
{
    try
    {
        if (storage.Writable() && await db.Database.CanConnectAsync(ct)
            && !(await db.Database.GetPendingMigrationsAsync(ct)).Any()) return Results.Ok();
    }
    catch (NpgsqlException) { }
    return Results.StatusCode(503);
});
app.Run();

public partial class Program;
