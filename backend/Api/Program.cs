using Microsoft.EntityFrameworkCore;
using Npgsql;

var command = args.FirstOrDefault();
var builder = WebApplication.CreateBuilder(command is "migrate" or "init-admin" ? [] : args);
builder.Services.AddDbContext<Store>((services, options) =>
{
    var config = services.GetRequiredService<IConfiguration>();
    var connection = new NpgsqlConnectionStringBuilder(config.GetConnectionString("Db")
        ?? "Host=127.0.0.1;Port=55432;Database=cats;Username=cats;Timeout=5");
    if (config["DB_PASSWORD"] is string password) connection.Password = password;
    options.UseNpgsql(connection.ConnectionString);
});
builder.Services.AddSingleton<Storage>();
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 11 * 1024 * 1024);
Auth.Configure(builder.Services);
var app = builder.Build();
if (command == "init-admin")
{
    await Auth.Bootstrap(app.Services);
    return;
}
var admin = Auth.Map(app);
Catalog.Map(app, admin);
Media.Map(app, admin);
if (command == "migrate")
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<Store>().Database.MigrateAsync();
    return;
}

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
