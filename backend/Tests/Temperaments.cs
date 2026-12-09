using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

public partial class Flow
{
    [Fact]
    public async Task SavedTemperamentsAreSharedByStaffAndPublishedWithTheCat()
    {
        const string optionsPath = Admin + "/cats/temperaments";
        const string value = "亲人不可抱";
        using var guest = Client();
        Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync(optionsPath)).StatusCode);
        await SignIn();
        Assert.Empty((await client.GetFromJsonAsync<string[]>(optionsPath))!);
        (await client.PostAsJsonAsync(Admin + "/users", new Accounts.Create("writer", "Example8", "Editor"))).EnsureSuccessStatusCode();
        using var editor = Client();
        (await Login(editor, "writer", "Example8")).EnsureSuccessStatusCode();
        await Csrf(editor);

        using var scope = factory.Services.CreateScope();
        var campus = (await scope.ServiceProvider.GetRequiredService<Store>().Campuses.SingleAsync()).Id;
        var cat = await NewCat();
        var path = "/api/v1/cats/" + cat.Id;
        var draft = cat.Draft! with { Name = "团子", CampusId = campus, CoatColor = "unknown", Temperament = "　" + value + " " };
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(cat, draft with { Temperament = new string('猫', 201) })).StatusCode);
        Assert.Empty((await editor.GetFromJsonAsync<string[]>(optionsPath))!);

        var saved = await Result(Save(cat, draft));
        Assert.Equal(value, saved.Draft!.Temperament);
        Assert.Equal(HttpStatusCode.Conflict, (await Save(cat, draft with { Temperament = "未保存" })).StatusCode);
        Assert.Equal(new[] { value }, await editor.GetFromJsonAsync<string[]>(optionsPath));
        Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync(path)).StatusCode);

        var anotherCat = await Result(editor.PostAsync(Admin + "/cats", null));
        var anotherDraft = anotherCat.Draft! with { Temperament = value };
        await Result(editor.PutAsJsonAsync(Admin + $"/cats/{anotherCat.Id}/draft", new SaveInput(anotherCat.Version, anotherDraft)));
        Assert.Equal(new[] { value }, await client.GetFromJsonAsync<string[]>(optionsPath));

        var published = await Result(Change(saved));
        Assert.Equal(value, (await guest.GetFromJsonAsync<Detail>(path))!.Temperament);
        var cleared = await Result(Save(published, draft with { Temperament = "　 " }));
        Assert.Null(cleared.Draft!.Temperament);
        Assert.Equal(value, (await guest.GetFromJsonAsync<Detail>(path))!.Temperament);
        await Result(Change(cleared));
        Assert.False((await guest.GetFromJsonAsync<JsonElement>(path)).TryGetProperty("temperament", out _));
        Assert.Equal(new[] { value }, await editor.GetFromJsonAsync<string[]>(optionsPath));
    }
}
