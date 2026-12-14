using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System.Net;
using Xunit;

public partial class Flow : IAsyncLifetime
{
    private readonly string root = Path.Combine(Path.GetTempPath(), "cat-" + Guid.NewGuid());
    private readonly WebApplicationFactory<Program> factory;
    private readonly HttpClient client;
    private readonly TestClock clock = new();

    sealed class TestClock : TimeProvider
    {
        public DateTimeOffset? Now { get; set; }
        public override DateTimeOffset GetUtcNow() => Now ?? base.GetUtcNow();
    }

    public Flow()
    {
        var database = "test_" + Guid.NewGuid().ToString("N");
        var password = Environment.GetEnvironmentVariable("DB_PASSWORD") ?? "";
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b
            .UseSetting("ConnectionStrings:Db", $"Host=127.0.0.1;Port=55432;Username=cats;Password={password};Database={database};Ssl Mode=Disable;GSS Encryption Mode=Disable;Timeout=5")
            .UseSetting("MediaRoot", root)
            .UseSetting("WeChat:AppId", "test")
            .UseSetting("WeChat:Secret", "synthetic")
            .ConfigureServices(services => services.AddSingleton<WeChatExchange>(new FakeWeChat()))
            .ConfigureServices(services => services.AddSingleton<TimeProvider>(clock))
            .ConfigureLogging(logging => logging.ClearProviders().AddProvider(adminCredentials)));
        client = Client();
    }

    private HttpClient Client() => factory.CreateClient(new() { BaseAddress = new("https://localhost"), AllowAutoRedirect = false });

    public Task InitializeAsync() => Task.CompletedTask;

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
    [Trait("Category", "Core")]
    public async Task MigrationIsRepeatable()
    {
        using var scope = factory.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<Store>().Database.MigrateAsync();
        (await client.GetAsync("/health/live")).EnsureSuccessStatusCode();
        (await client.GetAsync("/health/ready")).EnsureSuccessStatusCode();
    }
}
