using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Xunit;

public partial class Flow
{
    [Fact]
    public async Task CampusRetirementRequiresRepublishing()
    {
        await SignIn();
        const string url = Admin + "/settings";
        var settings = (await client.GetFromJsonAsync<JsonObject>(url))!;
        var school = settings.Deserialize<SchoolInput>(JsonSerializerOptions.Web)!
            with { ExpectedVersion = settings["version"]!.GetValue<long>() };
        var original = school.Campuses.Single();
        var cat = await NewCat();
        var draft = new Draft("豆包", original.Id, "black", [], [await Photo()], "", "");
        cat = await Result(Save(cat, draft));
        var retire = school with { Campuses = [original with { Enabled = false }] };
        var race = await Task.WhenAll(Change(cat), client.PutAsJsonAsync(url, retire));
        Assert.Single(race, r => r.IsSuccessStatusCode);
        if (!race[0].IsSuccessStatusCode)
        {
            Assert.Equal(HttpStatusCode.BadRequest, race[0].StatusCode);
            (await client.PutAsJsonAsync(url, school with { ExpectedVersion = school.ExpectedVersion + 1 })).EnsureSuccessStatusCode();
            school = school with { ExpectedVersion = school.ExpectedVersion + 2 };
            cat = await Result(Change(cat));
        }
        else cat = (await race[0].Content.ReadFromJsonAsync<AdminCat>())!;
        var etag = (await client.GetAsync("/api/v1/config")).Headers.ETag;
        school = school with { Campuses = [new(null, "西校区", true), original] };
        var result = (await client.PutAsJsonAsync(url, school)).EnsureSuccessStatusCode();
        Assert.NotEqual(etag, (await client.GetAsync("/api/v1/config")).Headers.ETag);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync(url, school)).StatusCode);
        var west = (await result.Content.ReadFromJsonAsync<SchoolInput>())!.Campuses[0];
        cat = await Result(Save(cat, draft with { CampusId = west.Id }));
        var pending = await client.GetFromJsonAsync<JsonObject>(Admin + "/cats?status=published&campusId=" + west.Id);
        Assert.Empty(pending!["items"]!.AsArray());
        retire = school with { ExpectedVersion = school.ExpectedVersion + 1, Campuses = [west, original with { Enabled = false }] };
        Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync(url, retire)).StatusCode);
        await Result(Change(cat));
        (await client.PutAsJsonAsync(url, retire)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync(url, retire with { ExpectedVersion = retire.ExpectedVersion + 1, Campuses = [west] })).StatusCode);
    }

    [Fact]
    public async Task StaffBoundariesAndRevocation()
    {
        await SignIn();
        const string url = Admin + "/users";
        var owner = (await client.GetFromJsonAsync<JsonArray>(url))![0]!["id"];
        Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync(url + "/" + owner, new Accounts.Update(1, "Editor", true))).StatusCode);
        var password = Guid.NewGuid() + "Aa1!";
        var response = await client.PostAsJsonAsync(url, new Accounts.Create("writer", password, "Editor"));
        var id = (await response.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<JsonObject>())!["id"];
        using var staff = Client();
        async Task Token()
        {
            staff.DefaultRequestHeaders.Remove("X-CSRF");
            staff.DefaultRequestHeaders.Add("X-CSRF", (await staff.GetFromJsonAsync<JsonObject>(Admin + "/auth/csrf"))!["token"]!.ToString());
        }
        await Token();
        var login = new Auth.Login("writer", password);
        (await staff.PostAsJsonAsync(Admin + "/auth/login", login)).EnsureSuccessStatusCode();
        await Token();
        (await staff.PostAsync(Admin + "/cats", null)).EnsureSuccessStatusCode();
        foreach (var path in new[] { "/users", "/settings", "/image-settings", "/audit-events" })
            Assert.Equal(HttpStatusCode.Forbidden, (await staff.GetAsync(Admin + path)).StatusCode);
        using var logo = new MultipartFormDataContent();
        logo.Add(new StringContent("logo"), "purpose");
        Assert.Equal(HttpStatusCode.Forbidden, (await staff.PostAsync(Admin + "/media", logo)).StatusCode);
        (await client.PutAsJsonAsync(url + "/" + id, new Accounts.Update(1, "Editor", false))).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await staff.GetAsync(Admin + "/auth/me")).StatusCode);
        await Token();
        Assert.Equal(HttpStatusCode.Unauthorized, (await staff.PostAsJsonAsync(Admin + "/auth/login", login)).StatusCode);
        var events = await client.GetFromJsonAsync<JsonObject>(Admin + "/audit-events?objectId=" + id);
        Assert.Equal(2, events!["items"]!.AsArray().Count);
    }
}
