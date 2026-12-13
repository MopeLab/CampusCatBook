using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.EntityFrameworkCore;
using Xunit;

public partial class Flow
{
    [Fact]
    [Trait("Category", "Core")]
    public async Task TodayCatKeepsTheDailyPickAndReadsTheLiveCard()
    {
        clock.Now = new DateTimeOffset(2026, 12, 10, 15, 59, 59, TimeSpan.Zero);
        var date = new DateOnly(2026, 12, 10);
        using var visitor = Client();
        await SignIn();
        using var scope = factory.Services.CreateScope();
        var campus = (await scope.ServiceProvider.GetRequiredService<Store>().Campuses.SingleAsync()).Id;
        var draft = new Draft("团子", campus, "black", [], [], "", "");
        foreach (var status in new[] { CatLifeStatus.Adopted, CatLifeStatus.Deceased, CatLifeStatus.Missing, CatLifeStatus.Hospitalized })
            await Result(Change(await Result(Save(await NewCat(), draft with { LifeStatus = status }))));
        var cat = await Result(Save(await NewCat(), draft));
        Assert.Equal(new TodayCat(date, null), await Read());

        cat = await Result(Change(cat));
        var selected = Assert.IsType<CatCard>((await Read()).Cat);
        Assert.Equal(cat.Id, selected.Id);
        Assert.Null(selected.CoverId);

        var other = await Result(Save(await NewCat(), draft with { Name = "豆包" }));
        other = await Result(Change(other));
        var image = await Photo();
        cat = await Result(Save(cat, draft with { Name = "小团", PhotoIds = [image], Adoptable = true }));
        Assert.Equal(selected, (await Read()).Cat);

        cat = await Result(Change(cat));
        var sameDay = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Read()));
        Assert.All(sameDay, result => Assert.Equal(new TodayCat(date, selected with
        {
            Name = "小团",
            CoverId = image,
            Adoptable = true
        }), result));

        var changed = await Result(Save(cat, draft with { LifeStatus = CatLifeStatus.Hospitalized, Adoptable = true }));
        Assert.Equal(cat.Id, (await Read()).Cat?.Id);
        await Result(Change(changed));
        Assert.Equal(other.Id, (await Read()).Cat?.Id);
        await Result(Change(other, "unpublish"));
        Assert.Equal(new TodayCat(date, null), await Read());
        clock.Now = clock.GetUtcNow().AddSeconds(1);
        Assert.Equal(new TodayCat(date.AddDays(1), null), await Read());

        async Task<TodayCat> Read()
        {
            using var response = await visitor.GetAsync("/api/v1/cats/today");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore);
            return (await response.Content.ReadFromJsonAsync<TodayCat>())!;
        }
    }

    [Fact]
    public async Task RandomCatReturnsPublicDetailWithoutCaching()
    {
        await SignIn();
        using var visitor = Client();
        const string path = "/api/v1/cats/random";
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Store>();
        var campus = (await db.Campuses.SingleAsync()).Id;
        var cat = await NewCat();
        var draft = new Draft("团子", campus, "black", ["小团"], [], "白爪", "猫咪简介");
        cat = await Result(Save(cat, draft));
        await Empty();

        cat = await Result(Change(cat));
        cat = await Result(Save(cat, draft with { Name = "未公开改名" }));
        using (var response = await visitor.GetAsync(path))
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore);
            var detail = await response.Content.ReadFromJsonAsync<Detail>();
            Assert.NotNull(detail);
            Assert.Equal(cat.Id, detail.Id);
            Assert.Equal(draft.Name, detail.Name);
            Assert.Equal(draft.Aliases, detail.Aliases);
            Assert.Equal(draft.Bio, detail.Bio);
            Assert.Null(detail.CoverId);
            Assert.Empty(detail.PhotoIds);
        }

        await Result(Change(cat, "unpublish"));
        await Empty();

        async Task Empty()
        {
            using var response = await visitor.GetAsync(path);
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore);
            Assert.Empty(await response.Content.ReadAsStringAsync());
        }
    }

    [Fact]
    [Trait("Category", "Core")]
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

    [Fact]
    public async Task LifeStatusAndCustomFieldsFollowPublicationAndScopedCursors()
    {
        await SignIn();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Store>();
        var campus = (await db.Campuses.SingleAsync()).Id;

        async Task<AdminCat> Add(string status)
        {
            var cat = await NewCat();
            cat = await Result(Save(cat, new("团子", campus, "black", ["小团"], [], "", "") { LifeStatus = status }));
            return await Result(Change(cat));
        }

        var healthy = await Add(CatLifeStatus.Healthy);
        var hospital = await Add(CatLifeStatus.Hospitalized);
        var missing = await Add(CatLifeStatus.Missing);
        var adopted = await Add(CatLifeStatus.Adopted);
        var memorial = await Add(CatLifeStatus.Deceased);
        async Task<CatPage> Page(string query) => (await client.GetFromJsonAsync<CatPage>("/api/v1/cats?" + query))!;
        async Task<Detail> DetailOf(Guid id) => (await client.GetFromJsonAsync<Detail>("/api/v1/cats/" + id))!;

        Assert.Equal(5, (await Page("")).Items.Length);
        Assert.Equal(healthy.Id, Assert.Single((await Page("statusGroup=on-campus")).Items).Id);
        Assert.Equal(adopted.Id, Assert.Single((await Page("statusGroup=graduated")).Items).Id);
        Assert.Equal(memorial.Id, Assert.Single((await Page("statusGroup=memorial")).Items).Id);
        var leave = $"statusGroup=on-leave&q=小团&campusId={campus}&coatColor=black&limit=1";
        var first = await Page(leave);
        Assert.Equal(missing.Id, Assert.Single(first.Items).Id);
        Assert.NotNull(first.NextCursor);
        Assert.Equal(hospital.Id, Assert.Single((await Page(leave + "&cursor=" + first.NextCursor)).Items).Id);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/v1/cats?" +
            leave.Replace("on-leave", "memorial") + "&cursor=" + first.NextCursor)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/v1/cats?statusGroup=missing")).StatusCode);

        var draft = new Draft("团子", campus, "black", [], [], "", "")
        {
            LifeStatus = CatLifeStatus.Deceased,
            NeuterStatus = CatNeuterStatus.Neutered,
            StatusDate = new DateOnly(2026, 12, 1),
            StatusNote = " 病逝 ",
            CustomFields = [new("性格", " 亲人 "), new("生日", " "), new("体重", "5 kg")]
        };
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(healthy, draft with { CustomFields = [new("Ａ", "一"), new("a", "二")] })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(healthy, draft with { NeuterStatus = "invalid" })).StatusCode);
        healthy = await Result(Save(healthy, draft));
        var before = await DetailOf(healthy.Id);
        Assert.Equal(CatLifeStatus.Healthy, before.LifeStatus);
        Assert.Equal(CatNeuterStatus.Unknown, before.NeuterStatus);
        Assert.Null(before.StatusDate);
        Assert.Null(before.StatusNote);
        Assert.Null(before.CustomFields);

        healthy = await Result(Change(healthy));
        Assert.Equal(3, healthy.Published!.CustomFields!.Length);
        var published = await DetailOf(healthy.Id);
        Assert.Equal(CatLifeStatus.Deceased, published.LifeStatus);
        Assert.Equal(CatNeuterStatus.Neutered, published.NeuterStatus);
        Assert.Equal(draft.StatusDate, published.StatusDate);
        Assert.Equal("病逝", published.StatusNote);
        Assert.Equal(new CustomField[] { new("性格", "亲人"), new("体重", "5 kg") }, published.CustomFields);
        Assert.Empty((await Page("statusGroup=on-campus")).Items);

        healthy = await Result(Change(healthy, "unpublish"));
        Assert.Equal(healthy.Draft!.StatusDate, published.StatusDate);
        Assert.Equal(CatNeuterStatus.Neutered, healthy.Draft.NeuterStatus);
        Assert.Equal(3, healthy.Draft.CustomFields.Length);
        healthy = await Result(Save(healthy, draft with { LifeStatus = CatLifeStatus.Healthy, NeuterStatus = CatNeuterStatus.Unneutered }));
        Assert.Null(healthy.Draft!.StatusDate);
        Assert.Null(healthy.Draft.StatusNote);
        Assert.Equal(CatNeuterStatus.Unneutered, (await Result(Change(healthy))).Published!.NeuterStatus);
    }
}
