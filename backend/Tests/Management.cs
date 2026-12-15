using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using SkiaSharp;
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
    [Trait("Category", "Core")]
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
        await VerifySchoolCards(staff);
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

    async Task VerifySchoolCards(HttpClient staff)
    {
        const string url = Admin + "/school-cards", configUrl = "/api/v1/config";
        using var anonymous = Client();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(url)).StatusCode);
        var original = await anonymous.GetAsync(configUrl);
        var initial = (await original.Content.ReadFromJsonAsync<JsonObject>())!;
        Assert.Null(initial["notice"]);
        Assert.Equal("关于校猫志", initial["about"]!["title"]!.GetValue<string>());
        var current = (await staff.GetFromJsonAsync<JsonObject>(url))!;
        var version = current["version"]!.GetValue<long>();
        var notice = new { title = "请保持安静", body = new[] { new { text = "不追逐\n不抱猫", marks = new[] { "bold", "italic", "underline", "strike" } } } };
        var about = new { title = "关于猫协", body = new[] { new { text = "A < B & C" } } };
        var input = new { expectedVersion = version, notice, about };
        var invalid = new { expectedVersion = version, notice, about = new { about.title, body = new[] { new { text = "图片", marks = new[] { "image" } } } } };
        Assert.Equal(HttpStatusCode.BadRequest, (await staff.PutAsJsonAsync(url, invalid)).StatusCode);
        (await staff.PutAsJsonAsync(url, input)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await staff.PutAsJsonAsync(url, input)).StatusCode);

        using var request = new HttpRequestMessage(HttpMethod.Get, configUrl);
        request.Headers.IfNoneMatch.Add(original.Headers.ETag!);
        var updated = await anonymous.SendAsync(request);
        var config = (await updated.Content.ReadFromJsonAsync<JsonObject>())!;
        Assert.Equal(version + 1, config["version"]!.GetValue<long>());
        Assert.True(JsonNode.DeepEquals(JsonSerializer.SerializeToNode(notice), config["notice"]));
        Assert.True(JsonNode.DeepEquals(JsonSerializer.SerializeToNode(about), config["about"]));
        using var conditional = new HttpRequestMessage(HttpMethod.Get, configUrl);
        conditional.Headers.IfNoneMatch.Add(updated.Headers.ETag!);
        Assert.Equal(HttpStatusCode.NotModified, (await anonymous.SendAsync(conditional)).StatusCode);

        using var bitmap = new SKBitmap(32, 32);
        bitmap.Erase(SKColors.SteelBlue);
        using var png = bitmap.Encode(SKEncodedImageFormat.Png, 100);
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent("about-logo"), "purpose");
        form.Add(new ByteArrayContent(png.ToArray()), "file", "about.png");
        var upload = (await staff.PostAsync(Admin + "/media", form)).EnsureSuccessStatusCode();
        var id = (await upload.Content.ReadFromJsonAsync<Dictionary<string, Guid>>())!["id"];
        var publicLogo = $"/api/v1/media/{id}/logo";
        Assert.Equal(HttpStatusCode.NotFound, (await anonymous.GetAsync(publicLogo)).StatusCode);
        (await staff.GetAsync(upload.Headers.Location!)).EnsureSuccessStatusCode();
        using var contactForm = new MultipartFormDataContent();
        contactForm.Add(new StringContent("contact"), "purpose");
        contactForm.Add(new ByteArrayContent(png.ToArray()), "file", "qr.png");
        var qr = await staff.PostAsync(Admin + "/media", contactForm);
        var imageId = (await qr.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<Dictionary<string, Guid>>())!["id"];
        var contact = new { text = "联系猫协", copyText = "cat", imageId };
        var path = $"/api/v1/media/{imageId}/contact";
        Assert.Equal(HttpStatusCode.NotFound, (await anonymous.GetAsync(path)).StatusCode);
        var withLogo = new { expectedVersion = version + 1, notice, about, contact, aboutLogo = new { mode = "custom", id } };
        (await staff.PutAsJsonAsync(url, withLogo)).EnsureSuccessStatusCode();
        var withCustomLogo = (await anonymous.GetFromJsonAsync<JsonObject>(configUrl))!;
        Assert.Null(withCustomLogo["logoId"]);
        Assert.Equal(id, withCustomLogo["aboutLogoId"]!.GetValue<Guid>());
        (await anonymous.GetAsync(publicLogo)).EnsureSuccessStatusCode();

        var remove = new { expectedVersion = version + 2, notice = new { notice.title, body = Array.Empty<object>() }, about,
            aboutLogo = new { mode = "none", id = (Guid?)null } };
        (await staff.PutAsJsonAsync(url, remove)).EnsureSuccessStatusCode();
        var hidden = (await anonymous.GetFromJsonAsync<JsonObject>(configUrl))!;
        Assert.True(JsonNode.DeepEquals(JsonSerializer.SerializeToNode(contact), hidden["contact"]));
        Assert.Equal("image/jpeg", (await anonymous.GetAsync(path)).Content.Headers.ContentType!.MediaType);
        Assert.Null(hidden["notice"]);
        Assert.Null(hidden["aboutLogoId"]);
        Assert.Equal(HttpStatusCode.NotFound, (await anonymous.GetAsync(publicLogo)).StatusCode);
    }
}
