using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.EntityFrameworkCore;
using Xunit;

public partial class Flow
{
    [Fact]
    public async Task SearchAndCursorUseOnlyLiveVersions()
    {
        await SignIn();
        var image = await Photo();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Store>();
        var campus = (await db.Campuses.SingleAsync()).Id;
        async Task<AdminCat> Add(string coat, string[] aliases)
        {
            var c = await NewCat();
            c = await Result(Save(c, new("团子", campus, coat, aliases, [image], "", "")));
            return await Result(Change(c));
        }
        var a = await Add("black", ["团团", "小团", "Ｔ_１００％"]);
        var b = await Add("unknown", []);
        await Result(Save(b, new("草稿", campus, "black", [], [image], "", "")));
        await db.Cats.ExecuteUpdateAsync(s => s.SetProperty(c => c.FirstPublishedAt, a.Published!.FirstPublishedAt));
        const string path = "/api/v1/cats?";
        async Task<CatPage> Page(string q) => (await client.GetFromJsonAsync<CatPage>(path + q))!;
        Assert.Empty((await Page("q=草稿")).Items);
        Assert.Equal(a.Id, Assert.Single((await Page("q=t_100%25&campusId=" + campus + "&coatColor=black")).Items).Id);
        Assert.Single((await Page("q=%25")).Items);
        var first = await Page("q=团&limit=1");
        Assert.NotNull(first.NextCursor);
        var second = await Page("q=团&limit=1&cursor=" + first.NextCursor);
        Assert.NotEqual(Assert.Single(first.Items).Id, Assert.Single(second.Items).Id);
        Assert.Null(second.NextCursor);
        foreach (var invalid in new[] { "cursor=x", "limit=51", "coatColor=invalid", "limit=1&cursor=" + first.NextCursor })
            Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync(path + invalid)).StatusCode);
    }
}
