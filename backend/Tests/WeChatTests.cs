using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Xunit;

public partial class Flow
{
    const string OpenId = "synthetic-test-openid";
    const string WxLogin = "/api/v1/wechat/login";
    sealed class FakeWeChat() : WeChatExchange(null!, null!)
    {
        public override Task<string?> Exchange(string code, CancellationToken ct) =>
            Task.FromResult(code == "verified" ? OpenId : null);
    }

    [Fact]
    [Trait("Category", "Core")]
    public async Task MiniEditorRequiresLiveBindingAndCannotManageAccounts()
    {
        await SignIn();
        using var phone = Client();
        var login = new { code = "verified" };
        Assert.Equal(HttpStatusCode.Unauthorized, (await phone.PostAsJsonAsync(WxLogin, new { code = OpenId })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await phone.PostAsJsonAsync(WxLogin, login)).StatusCode);
        var identity = await phone.PostAsJsonAsync(WxLogin, new { code = "verified", identifyOnly = true });
        Assert.Equal(OpenId, Assert.Single((await identity.Content.ReadFromJsonAsync<JsonObject>())!).Value!.ToString());
        var create = new Accounts.Create("writer", "Example8", "Editor", [OpenId]);
        (await client.PostAsJsonAsync(Admin + "/users", create)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync(Admin + "/users", create with { Username = "another" })).StatusCode);
        var session = await phone.PostAsJsonAsync(WxLogin, login);
        var token = (await session.Content.ReadFromJsonAsync<JsonObject>())!["token"]!.ToString();
        phone.DefaultRequestHeaders.Authorization = new("Bearer", token);
        (await phone.PostAsync(Admin + "/cats", null)).EnsureSuccessStatusCode();
        (await phone.GetAsync(Admin + "/school-cards")).EnsureSuccessStatusCode();
        (await phone.GetAsync(Admin + "/submissions")).EnsureSuccessStatusCode();
        const string path = Admin + "/auth/openids";
        foreach (var restricted in new[] { "/users", "/auth/openids", "/settings" })
            Assert.Equal(HttpStatusCode.Unauthorized, (await phone.GetAsync(Admin + restricted)).StatusCode);
        using var writer = Client();
        (await Login(writer, "writer", "Example8")).EnsureSuccessStatusCode();
        await Csrf(writer);
        Assert.Equal(HttpStatusCode.Forbidden, (await writer.GetAsync(path + "?userId=" + Guid.NewGuid())).StatusCode);
        var data = (await writer.GetFromJsonAsync<JsonObject>(path))!;
        var change = new Accounts.Bindings(data["version"]!.GetValue<long>(), [], "Example8");
        Assert.Equal(HttpStatusCode.BadRequest, (await writer.PutAsJsonAsync(path, change with { OpenIds = [OpenId, OpenId+"1", OpenId+"2", OpenId+"3"] })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await writer.PutAsJsonAsync(path, change with { ExpectedVersion = 99 })).StatusCode);
        (await writer.PutAsJsonAsync(path, change)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await phone.GetAsync(Admin + "/cats")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await phone.PostAsJsonAsync(WxLogin, login)).StatusCode);
    }
}
