using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

public partial class Flow
{
    const string Admin = "/api/v1/admin";
    async Task Csrf()
    {
        var csrf = await client.GetFromJsonAsync<Dictionary<string, string>>(Admin + "/auth/csrf");
        client.DefaultRequestHeaders.Remove("X-CSRF");
        client.DefaultRequestHeaders.Add("X-CSRF", csrf!["token"]);
    }

    async Task SignIn()
    {
        using var scope = factory.Services.CreateScope();
        var password = Guid.NewGuid() + "Aa1!";
        Assert.True(await Auth.Initialize(scope.ServiceProvider, "admin", password));
        Assert.False(await Auth.Initialize(scope.ServiceProvider, "another", password));
        await Csrf();
        var login = await client.PostAsJsonAsync(Admin + "/auth/login", new { username = "admin", password });
        login.EnsureSuccessStatusCode();
        await Csrf();
    }

    [Fact]
    public async Task SessionRequiresCsrf()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(Admin + "/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsync(Admin + "/auth/login", null)).StatusCode);
        await SignIn();
        (await client.GetAsync(Admin + "/auth/me")).EnsureSuccessStatusCode();
        (await client.PostAsync(Admin + "/auth/logout", null)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(Admin + "/auth/me")).StatusCode);
    }
}
