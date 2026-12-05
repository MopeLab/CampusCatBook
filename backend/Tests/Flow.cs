using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using System.Net;
using Xunit;

public partial class Flow : IAsyncLifetime
{
    private readonly string root = Path.Combine(Path.GetTempPath(), "cat-" + Guid.NewGuid());
    private readonly WebApplicationFactory<Program> factory;
    private readonly HttpClient client;
    public Flow()
    {
        var database = "test_" + Guid.NewGuid().ToString("N");
        var password = Environment.GetEnvironmentVariable("DB_PASSWORD") ?? "";
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b
            .UseSetting("ConnectionStrings:Db", $"Host=127.0.0.1;Port=55432;Username=cats;Password={password};Database={database};Ssl Mode=Disable;GSS Encryption Mode=Disable;Timeout=5")
            .UseSetting("MediaRoot", root));
        client = Client();
    }

    private HttpClient Client() => factory.CreateClient(new() { BaseAddress = new("https://localhost"), AllowAutoRedirect = false });

    public async Task InitializeAsync()
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Store>();
        Assert.StartsWith("test_", db.Database.GetDbConnection().Database);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await client.GetAsync("/health/ready")).StatusCode);
        await db.Database.MigrateAsync();
    }

    public async Task DisposeAsync()
    {
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Store>();
            Assert.StartsWith("test_", db.Database.GetDbConnection().Database);
            await db.Database.EnsureDeletedAsync();
        }
        await factory.DisposeAsync();
        if (Directory.Exists(root)) Directory.Delete(root, true);
    }

    [Fact]
    public async Task MigrationIsRepeatable()
    {
        using var scope = factory.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<Store>().Database.MigrateAsync();
        (await client.GetAsync("/health/live")).EnsureSuccessStatusCode();
        (await client.GetAsync("/health/ready")).EnsureSuccessStatusCode();
    }
}
