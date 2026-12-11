using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

public partial class Flow
{
    static readonly Guid MainCampus = Guid.Parse("00000000-0000-4000-8000-000000000001");

    async Task<AdminCat> NewFamilyCat(string name, params string[] aliases)
    {
        var cat = await NewCat();
        return await Result(Save(cat, cat.Draft! with
        {
            Name = name, Aliases = aliases, CampusId = MainCampus, CoatColor = "unknown"
        }));
    }

    [Fact]
    [Trait("Category", "Core")]
    public async Task CatRelationshipsFollowDraftsAndPublicVisibility()
    {
        await SignIn();
        using var guest = Client();
        var mother = await NewFamilyCat("花花");
        var a = await NewFamilyCat("团子", "小团");
        var c = await NewFamilyCat("汤圆");
        var cover = await Photo();
        var laterPhoto = await Photo();
        string Targets(string term) => $"{Admin}/cats/{mother.Id}/relation-targets?q={term}";
        Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync(Targets("小团"))).StatusCode);
        var targets = await client.GetFromJsonAsync<JsonElement>(Targets("小团"));
        Assert.Equal(a.Id, Assert.Single(targets.EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Empty((await client.GetFromJsonAsync<JsonElement>(Targets("花花"))).EnumerateArray());

        var motherDraft = mother.Draft! with
        {
            Relations = [new(a.Id, "son", "mother"), new(c.Id, "son", "mother")],
            PhotoIds = [cover, laterPhoto],
            CoatColor = "calico"
        };
        mother = await Result(Save(mother, motherDraft));
        var aAfterSave = (await client.GetFromJsonAsync<AdminCat>($"{Admin}/cats/{a.Id}"))!;
        Assert.Equal(a.Version, aAfterSave.Version);
        Assert.Empty(aAfterSave.Draft!.Relations!);
        Assert.Contains(new AdminCatRelation(mother.Id, "花花", MainCampus, "mother", "son", mother.Id), aAfterSave.Relations!);
        Assert.Contains(new AdminCatRelation(c.Id, "汤圆", MainCampus, "brothers", null, null), aAfterSave.Relations!);

        Task<Detail?> PublicCat(AdminCat cat) => guest.GetFromJsonAsync<Detail>("/api/v1/cats/" + cat.Id);
        a = await Result(Change(a));
        c = await Result(Change(c));
        Assert.Null((await PublicCat(a))!.Relations);
        mother = await Result(Change(mother));
        var publicMother = new CatLink(mother.Id, "花花", "mother") { CoverId = cover, CoatColor = "calico" };
        Assert.Equal(publicMother, (await PublicCat(a))!.Relations![0]);
        (await guest.GetAsync($"/api/v1/media/{cover}/card")).EnsureSuccessStatusCode();
        Assert.Contains(new CatLink(a.Id, "团子", "brothers") { CoatColor = "unknown" }, (await PublicCat(c))!.Relations!);
        Assert.Equal(2, (await PublicCat(mother))!.Relations!.Length);
        Assert.NotEmpty((await guest.GetFromJsonAsync<Detail>("/api/v1/cats/random"))!.Relations!);

        c = await Result(Save(c, aAfterSave.Draft with { Name = "新汤圆", Relations = null }));
        Assert.Contains(new CatLink(c.Id, "汤圆", "brothers") { CoatColor = "unknown" }, (await PublicCat(a))!.Relations!);
        mother = await Result(Save(mother, motherDraft with { Relations = null, PhotoIds = [laterPhoto, cover] }));
        Assert.Equal(2, mother.Draft!.Relations!.Length);
        Assert.Equal(publicMother, (await PublicCat(a))!.Relations![0]);
        mother = await Result(Change(mother));
        Assert.Equal(publicMother with { CoverId = laterPhoto }, (await PublicCat(a))!.Relations![0]);
        mother = await Result(Save(mother, motherDraft with { Relations = [] }));
        Assert.Null(mother.Relations);
        Assert.NotEmpty((await PublicCat(a))!.Relations!);
        mother = await Result(Change(mother));
        Assert.Null((await PublicCat(a))!.Relations);

        mother = await Result(Save(mother, motherDraft));
        mother = await Result(Change(mother));
        mother = await Result(Change(mother, "unpublish"));
        Assert.Equal(2, mother.Draft!.Relations!.Length);
        Assert.Null((await PublicCat(a))!.Relations);
        await Result(Change(mother));
        Assert.Equal(2, (await PublicCat(a))!.Relations!.Length);
    }

    [Fact]
    [Trait("Category", "Core")]
    public async Task PlaymatesAndCustomNamesKeepTheirDirectionAndPublicationState()
    {
        await SignIn();
        using var guest = Client();
        var source = await NewFamilyCat("团子");
        var original = source.Draft!;
        var playmate = await Result(Change(await NewFamilyCat("煤球")));
        var same = await Result(Change(await NewFamilyCat("乌龙")));
        var different = await Result(Change(await NewFamilyCat("小满")));
        var bad = new CatRelationInput(different.Id, "custom", "custom");
        foreach (var label in new[] { "　", new string('猫', 41), "第一行\n第二行", "<b>称呼</b>" })
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await Save(source,
                original with { Relations = [bad with { Label = label }] })).StatusCode);
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(source,
            original with { Relations = [bad with { Label = "带队猫", ReverseLabel = "猫\t友" }] })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(source,
            original with { Relations = [new(playmate.Id, "playmate", "sibling")] })).StatusCode);

        source = await Result(Change(source));
        source = await Result(Save(source, original with
        {
            Relations = [
                new(playmate.Id, "playmate", "playmate"),
                new(same.Id, "custom", "custom") { Label = "  饭搭子  ", ReverseLabel = "　" },
                new(different.Id, "custom", "custom") { Label = "带队猫", ReverseLabel = " 跟班 " }
            ]
        }));
        var savedSame = Assert.Single(source.Draft!.Relations!, link => link.TargetCatId == same.Id);
        Assert.Equal("饭搭子", savedSame.Label);
        Assert.Null(savedSame.ReverseLabel);

        async Task<AdminCatRelation> Incoming(AdminCat cat) =>
            Assert.Single((await client.GetFromJsonAsync<AdminCat>($"{Admin}/cats/{cat.Id}"))!.Relations!);
        Assert.Equal("playmate", (await Incoming(playmate)).Type);
        Assert.Equal("饭搭子", (await Incoming(same)).Label);
        Assert.Equal("跟班", (await Incoming(different)).Label);
        Task<Detail?> PublicCat(AdminCat cat) => guest.GetFromJsonAsync<Detail>("/api/v1/cats/" + cat.Id);
        Assert.Null((await PublicCat(playmate))!.Relations);
        Assert.Null((await PublicCat(same))!.Relations);

        source = await Result(Change(source));
        var published = (await PublicCat(source))!.Relations!;
        Assert.Contains(published, link => link.TargetCatId == playmate.Id && link.Type == "playmate" && link.Label == null);
        Assert.Contains(published, link => link.TargetCatId == different.Id && link.Label == "带队猫");
        Assert.Equal("playmate", Assert.Single((await PublicCat(playmate))!.Relations!).Type);
        Assert.Equal("饭搭子", Assert.Single((await PublicCat(same))!.Relations!).Label);
        Assert.Equal("跟班", Assert.Single((await PublicCat(different))!.Relations!).Label);

        source = await Result(Change(source, "unpublish"));
        Assert.Equal("跟班", Assert.Single(source.Draft!.Relations!, link => link.TargetCatId == different.Id).ReverseLabel);
        await Result(Change(source));
        Assert.Equal("跟班", Assert.Single((await PublicCat(different))!.Relations!).Label);
    }

    [Fact]
    [Trait("Category", "Core")]
    public async Task ConcurrentOppositeRelationsHaveOneOwnerAndRejectCycles()
    {
        await SignIn();
        var a = await NewFamilyCat("甲");
        var b = await NewFamilyCat("乙");
        var c = await NewFamilyCat("丙");
        var aToB = new CatRelationInput(b.Id, "father", "child");
        var bToA = new CatRelationInput(a.Id, "child", "father");
        var requests = await Task.WhenAll(
            Save(a, a.Draft! with { Relations = [aToB] }),
            Save(b, b.Draft! with { Relations = [bToA] }));
        Assert.Single(requests, r => r.StatusCode == HttpStatusCode.OK);
        var conflict = Assert.Single(requests, r => r.StatusCode == HttpStatusCode.Conflict);
        Assert.Equal("relation_conflict", (await conflict.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        a = (await client.GetFromJsonAsync<AdminCat>($"{Admin}/cats/{a.Id}"))!;
        b = (await client.GetFromJsonAsync<AdminCat>($"{Admin}/cats/{b.Id}"))!;
        Assert.Equal(b.Id, Assert.Single(a.Relations!).TargetCatId);
        Assert.Equal(a.Id, Assert.Single(b.Relations!).TargetCatId);
        Assert.Equal(1, a.Draft!.Relations!.Length + b.Draft!.Relations!.Length);
        b = await Result(Save(b, b.Draft! with { Relations = [.. b.Draft.Relations!, new(c.Id, "father", "child")] }));
        var cycle = await Save(c, c.Draft! with { Relations = [new(a.Id, "father", "child")] });
        Assert.Equal(HttpStatusCode.BadRequest, cycle.StatusCode);
        Assert.Equal("invalid_relation", (await cycle.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(c, c.Draft! with { Relations = [new(c.Id, "sibling", "sibling")] })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(c, c.Draft! with { Relations = [new(Guid.NewGuid(), "sibling", "sibling")] })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(c, c.Draft! with { Relations = [new(a.Id, "father", "mother")] })).StatusCode);
    }
}
