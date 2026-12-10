using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Xunit;
using User = Microsoft.AspNetCore.Identity.IdentityUser<System.Guid>;

public partial class Flow
{
    const string Admin = "/api/v1/admin";
    private readonly AdminCredentials adminCredentials = new();

    static async Task Csrf(HttpClient client)
    {
        var csrf = await client.GetFromJsonAsync<Dictionary<string, string>>(Admin + "/auth/csrf");
        client.DefaultRequestHeaders.Remove("X-CSRF");
        client.DefaultRequestHeaders.Add("X-CSRF", csrf!["token"]);
    }

    async Task SignIn()
    {
        var password = Assert.Single(adminCredentials.Passwords);
        Assert.True(password.Length == 12 && password.All(char.IsAsciiLetterOrDigit));
        (await Login(client, "admin", password)).EnsureSuccessStatusCode();
        await Csrf(client);
    }

    static async Task<HttpResponseMessage> Login(HttpClient client, string username, string password)
    {
        await Csrf(client);
        return await client.PostAsJsonAsync(Admin + "/auth/login", new Auth.Login(username, password));
    }

    [Fact]
    [Trait("Category", "Core")]
    public async Task SessionRequiresCsrf()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(Admin + "/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsync(Admin + "/auth/login", null)).StatusCode);
        await SignIn();
        (await client.GetAsync(Admin + "/auth/me")).EnsureSuccessStatusCode();
        (await client.PostAsync(Admin + "/auth/logout", null)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(Admin + "/auth/me")).StatusCode);
    }

    [Fact]
    public async Task ForcedInitializationRestoresOnlyAdmin()
    {
        await SignIn();
        const string usersPath = Admin + "/users";
        const string otherPassword = "Example8";
        (await client.PostAsJsonAsync(usersPath, new Accounts.Create("owner", otherPassword, "Admin"))).EnsureSuccessStatusCode();
        using var other = Client();
        (await Login(other, "owner", otherPassword)).EnsureSuccessStatusCode();
        var original = Assert.Single((await other.GetFromJsonAsync<JsonArray>(usersPath))!, u => u!["username"]!.ToString() == "admin")!;
        var oldPassword = adminCredentials.Passwords.Single();

        await AdminInitialization.Run(factory.Services, force: true);
        var newPassword = adminCredentials.Passwords.Last();
        Assert.True(newPassword != oldPassword);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(Admin + "/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(client, "admin", oldPassword)).StatusCode);
        (await Login(client, "admin", newPassword)).EnsureSuccessStatusCode();
        (await other.GetAsync(Admin + "/auth/me")).EnsureSuccessStatusCode();

        var before = (await other.GetFromJsonAsync<JsonArray>(usersPath))!;
        var owner = Assert.Single(before, u => u!["username"]!.ToString() == "owner");
        var admin = Assert.Single(before, u => u!["username"]!.ToString() == "admin")!;
        var id = admin["id"]!.ToString();
        Assert.Equal(original["id"]!.ToString(), id);
        await Csrf(other);
        (await other.PutAsJsonAsync(usersPath + "/" + id, new Accounts.Update(admin["version"]!.GetValue<long>(), "Editor", false))).EnsureSuccessStatusCode();
        await AdminInitialization.Run(factory.Services);
        Assert.Equal(2, adminCredentials.Passwords.Count);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Store>();
            var locked = await db.Users.SingleAsync(u => u.Id == Guid.Parse(id));
            locked.AccessFailedCount = 5;
            locked.LockoutEnd = DateTimeOffset.UtcNow.AddHours(1);
            await db.SaveChangesAsync();
        }

        await AdminInitialization.Run(factory.Services, force: true);
        Assert.Equal(3, adminCredentials.Passwords.Count);
        (await Login(client, "admin", adminCredentials.Passwords.Last())).EnsureSuccessStatusCode();
        var after = (await other.GetFromJsonAsync<JsonArray>(usersPath))!;
        Assert.True(JsonNode.DeepEquals(owner, Assert.Single(after, u => u!["username"]!.ToString() == "owner")));
        var restored = Assert.Single(after, u => u!["username"]!.ToString() == "admin")!;
        Assert.Equal(id, restored["id"]!.ToString());
        Assert.Equal("Admin", restored["role"]!.ToString());
        Assert.True(restored["enabled"]!.GetValue<bool>());
    }

    [Fact]
    public async Task InitializationWithOnlyEditorsCreatesOneAdmin()
    {
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
            var admin = (await users.FindByNameAsync("admin"))!;
            Assert.True((await users.DeleteAsync(admin)).Succeeded);
            var editor = new User { UserName = "writer" };
            Assert.True((await users.CreateAsync(editor, "Example8")).Succeeded);
            Assert.True((await users.AddToRoleAsync(editor, "Editor")).Succeeded);
        }

        await Task.WhenAll(AdminInitialization.Run(factory.Services), AdminInitialization.Run(factory.Services));
        Assert.Equal(2, adminCredentials.Passwords.Count);
        (await Login(client, "admin", adminCredentials.Passwords.Last())).EnsureSuccessStatusCode();
        using var writer = Client();
        (await Login(writer, "writer", "Example8")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await writer.GetAsync(Admin + "/users")).StatusCode);
    }

    [Fact]
    public async Task CreatingAndChangingPasswordAcceptsEightCharactersWithoutSymbols()
    {
        await SignIn();
        const string users = Admin + "/users";
        const string changePassword = Admin + "/auth/change-password";
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync(users, new Accounts.Create("writer", "Short1A", "Editor"))).StatusCode);
        (await client.PostAsJsonAsync(users, new Accounts.Create("writer", "Example8", "Editor"))).EnsureSuccessStatusCode();
        using var writer = Client();
        (await Login(writer, "writer", "Example8")).EnsureSuccessStatusCode();
        await Csrf(writer);
        Assert.Equal(HttpStatusCode.BadRequest, (await writer.PostAsJsonAsync(changePassword, new Accounts.PasswordChange("Example8", "Short1A"))).StatusCode);
        (await writer.PostAsJsonAsync(changePassword, new Accounts.PasswordChange("Example8", "Another8"))).EnsureSuccessStatusCode();
        (await Login(writer, "writer", "Another8")).EnsureSuccessStatusCode();
    }

    private sealed class AdminCredentials : ILoggerProvider, ILogger
    {
        public ConcurrentQueue<string> Passwords { get; } = new();
        public ILogger CreateLogger(string categoryName) => categoryName == nameof(AdminInitialization) ? this : Microsoft.Extensions.Logging.Abstractions.NullLogger.Instance;
        public bool IsEnabled(LogLevel logLevel) => true;
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public void Dispose() { }
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (state is IEnumerable<KeyValuePair<string, object?>> fields)
                foreach (var field in fields)
                    if (field.Key == "Password" && field.Value is string password) Passwords.Enqueue(password);
        }
    }
}
