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

    [Fact]
    public async Task CoatOptionsUseAllLiveCatsInTheSelectedCampus()
    {
        await SignIn();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Store>();
        var main = (await db.Campuses.SingleAsync()).Id;
        var west = new Campus(Guid.NewGuid(), "西校区", "西校区", true, 1);
        db.Campuses.Add(west);
        await db.SaveChangesAsync();

        async Task<AdminCat> Publish(string name, Guid campus, string coat)
        {
            var cat = await NewCat();
            cat = await Result(Save(cat, new(name, campus, coat, [], [], "", "")));
            return await Result(Change(cat));
        }

        var orange = await Publish("橘子", main, "orange");
        await Publish("小墨", main, "black");
        await Publish("灰灰", west.Id, "gray");
        orange = await Result(Save(orange, new("待发布", main, "colorpoint", [], [], "", "")));

        async Task<CatPage> Page(string query) => (await client.GetFromJsonAsync<CatPage>("/api/v1/cats?" + query))!;
        var first = await Page("includeCoats=true&limit=1");
        Assert.Equal(new[] { "orange", "black", "gray" }, first.AvailableCoats!.Select(c => c.Code));
        Assert.Equal("橘系", first.AvailableCoats![0].Label);
        Assert.Null((await Page("includeCoats=true&limit=1&cursor=" + first.NextCursor)).AvailableCoats);
        Assert.Null((await Page("")).AvailableCoats);
        var filtered = await Page($"includeCoats=true&campusId={main}&q=灰灰&coatColor=black");
        Assert.Empty(filtered.Items);
        Assert.Equal(new[] { "orange", "black" }, filtered.AvailableCoats!.Select(c => c.Code));
        Assert.Equal("gray", Assert.Single((await Page($"includeCoats=true&campusId={west.Id}")).AvailableCoats!).Code);
        Assert.Empty((await Page($"includeCoats=true&campusId={Guid.NewGuid()}")).AvailableCoats!);

        await Result(Change(orange));
        var updated = await Page($"includeCoats=true&campusId={main}");
        Assert.Equal(new[] { "black", "colorpoint" }, updated.AvailableCoats!.Select(c => c.Code));
    }
}
