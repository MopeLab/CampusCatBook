using System.Net;
using System.Net.Http.Json;
using Xunit;

public partial class Flow
{
    async Task<AdminCat> NewCat() => (await (await client.PostAsync(Admin + "/cats", null)).EnsureSuccessStatusCode().Content.ReadFromJsonAsync<AdminCat>())!;
    Task<HttpResponseMessage> Save(AdminCat c, Draft d) => client.PutAsJsonAsync(Admin + "/cats/" + c.Id + "/draft", new SaveInput(c.Version, d));

    [Fact]
    public async Task ConcurrentSavesHaveOneWinner()
    {
        var response = await client.GetAsync("/api/v1/config");
        var query = new HttpRequestMessage(HttpMethod.Get, "/api/v1/config");
        query.Headers.IfNoneMatch.Add(response.Headers.ETag!);
        Assert.Equal(HttpStatusCode.NotModified, (await client.SendAsync(query)).StatusCode);
        await SignIn();
        var cat = await NewCat();
        var d = cat.Draft! with { Name = "团子", Aliases = ["Ｔ", "t"] };
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(cat, d)).StatusCode);
        d = d with { Aliases = ["小团"] };
        var results = await Task.WhenAll(Save(cat, d), Save(cat, d));
        Assert.Contains(results, r => r.StatusCode == HttpStatusCode.Conflict);
        Assert.Contains(results, r => r.StatusCode == HttpStatusCode.OK);
        var reloaded = await client.GetFromJsonAsync<AdminCat>(Admin + "/cats/" + cat.Id);
        Assert.Equal(2, reloaded!.Version);
        Assert.Equal(d.Name, reloaded.Draft!.Name);
        Assert.Null(reloaded.Published);
    }
}
