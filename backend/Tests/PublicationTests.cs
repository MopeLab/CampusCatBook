using Microsoft.Extensions.DependencyInjection;
using Microsoft.EntityFrameworkCore;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

public partial class Flow
{
    static async Task<AdminCat> Result(Task<HttpResponseMessage> task) =>
        (await (await task).EnsureSuccessStatusCode().Content.ReadFromJsonAsync<AdminCat>())!;
    Task<HttpResponseMessage> Change(AdminCat c, string action = "publish") =>
        client.PostAsJsonAsync(Admin + "/cats/" + c.Id + "/" + action, new Transition(c.Version));

    [Fact]
    [Trait("Category", "Core")]
    public async Task PublishRollbackWithdrawAndRepublish()
    {
        await SignIn();
        using var guest = Client();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Store>();
        var cat = await NewCat();
        string path = "/api/v1/cats/" + cat.Id;
        string Image(Guid id) => "/api/v1/media/" + id + "/detail";
        async Task Hidden(string url)
        {
            var response = await guest.GetAsync(url);
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
            Assert.True(response.Headers.CacheControl!.NoStore);
        }
        await Hidden(path);
        var a = await Photo();
        var b = await Photo();
        var campus = await db.Campuses.SingleAsync();
        var d = cat.Draft! with { Name = "团子", CampusId = campus.Id, CoatColor = "unknown", Location = " 图书馆南侧 " };
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(cat, d with { Location = "<地点>" })).StatusCode);
        cat = await Result(Save(cat, d with { CoatColor = null }));
        Assert.Equal(HttpStatusCode.BadRequest, (await Change(cat)).StatusCode);
        cat = await Result(Save(cat, d with { PhotoIds = [a] }));
        var preview = cat;
        cat = await Result(Change(cat));
        Assert.Equal(HttpStatusCode.Conflict, (await Change(preview)).StatusCode);
        var first = (await guest.GetFromJsonAsync<Detail>(path))!;
        Assert.Equal(a, first.CoverId);
        Assert.Equal("图书馆南侧", first.Location);
        var west = new Campus(Guid.NewGuid(), "西", "西", true, 1);
        db.Add(west);
        await db.SaveChangesAsync();
        cat = await Result(Save(cat, d with { Name = "豆包", CampusId = west.Id, PhotoIds = [b], Location = "西门花坛" }));
        await Hidden(Image(b));
        var stillPublished = (await guest.GetFromJsonAsync<Detail>(path))!;
        Assert.Equal("团子", stillPublished.Name);
        Assert.Equal("图书馆南侧", stillPublished.Location);
        // Force the final audit insert to fail after the previous revision was deactivated.
        var conflict = new Audit(Guid.NewGuid(), cat.Id, Guid.NewGuid(), "test", cat.Version + 1, DateTime.UtcNow);
        db.Add(conflict);
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.InternalServerError, (await Change(cat)).StatusCode);
        Assert.Equal(campus.Id, (await guest.GetFromJsonAsync<Detail>(path))!.CampusId);
        (await guest.GetAsync(Image(a))).EnsureSuccessStatusCode();
        db.Remove(conflict);
        await db.SaveChangesAsync();
        cat = await Result(Change(cat));
        await Hidden(Image(a));
        Assert.Equal(west.Id, (await guest.GetFromJsonAsync<Detail>(path))!.CampusId);
        cat = await Result(Change(cat, "unpublish"));
        Assert.Equal("豆包", cat.Draft!.Name);
        Assert.Equal("西门花坛", cat.Draft.Location);
        await Hidden(path);
        await Hidden(Image(b));
        cat = await Result(Change(cat));
        Assert.Equal(first.FirstPublishedAt, cat.Published!.FirstPublishedAt);
        Assert.Equal("西门花坛", (await guest.GetFromJsonAsync<Detail>("/api/v1/cats/random"))!.Location);
        (await guest.GetAsync(Image(b))).EnsureSuccessStatusCode();
        Assert.Equal(4, await db.Set<Audit>().CountAsync());
    }

    [Fact]
    [Trait("Category", "Core")]
    public async Task OptionalProfileFieldsFollowThePublishedRevision()
    {
        await SignIn();
        using var guest = Client();
        using var scope = factory.Services.CreateScope();
        var campus = await scope.ServiceProvider.GetRequiredService<Store>().Campuses.SingleAsync();
        var cat = await NewCat();
        var path = "/api/v1/cats/" + cat.Id;
        Task<JsonElement> PublicDetail() => guest.GetFromJsonAsync<JsonElement>(path);
        async Task<JsonElement> PublicCard() =>
            (await guest.GetFromJsonAsync<JsonElement>("/api/v1/cats")).GetProperty("items")[0];
        var empty = cat.Draft! with { Name = "米粒", CampusId = campus.Id, CoatColor = "unknown" };
        cat = await Result(Save(cat, empty));
        cat = await Result(Change(cat));

        var filled = empty with
        {
            Gender = CatGender.Female,
            Adoptable = true,
            NeuterStatus = CatNeuterStatus.Neutered,
            NeuterDate = new(2026, 11, 18),
            Notes = " 慢热\n熟悉后很亲人 "
        };
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(cat, filled with { Gender = "invalid" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(cat, filled with { Notes = "<b>备注</b>" })).StatusCode);
        foreach (var status in new[] { CatLifeStatus.Adopted, CatLifeStatus.Deceased })
        {
            using var conflict = await Save(cat, filled with { LifeStatus = status });
            Assert.Equal(HttpStatusCode.BadRequest, conflict.StatusCode);
            var problem = await conflict.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal(1, problem.GetProperty("errors").GetProperty("adoptable").GetArrayLength());
        }
        cat = await Result(Save(cat, filled));
        var before = await PublicDetail();
        foreach (var field in new[] { "gender", "adoptable", "neuterDate", "notes" })
            Assert.False(before.TryGetProperty(field, out _));
        Assert.False((await PublicCard()).TryGetProperty("adoptable", out _));

        cat = await Result(Change(cat));
        var published = await PublicDetail();
        Assert.Equal("female", published.GetProperty("gender").GetString());
        Assert.True(published.GetProperty("adoptable").GetBoolean());
        Assert.True((await PublicCard()).GetProperty("adoptable").GetBoolean());
        Assert.Equal("2026-11-18", published.GetProperty("neuterDate").GetString());
        Assert.Equal("慢热\n熟悉后很亲人", published.GetProperty("notes").GetString());

        cat = await Result(Change(cat, "unpublish"));
        Assert.Equal(filled.Gender, cat.Draft!.Gender);
        Assert.True(cat.Draft.Adoptable);
        Assert.Equal(filled.NeuterDate, cat.Draft.NeuterDate);
        Assert.Equal(filled.Notes!.Trim(), cat.Draft.Notes);

        cat = await Result(Save(cat, filled with
        {
            Gender = CatGender.Unknown, LifeStatus = CatLifeStatus.Adopted, Adoptable = false,
            NeuterStatus = CatNeuterStatus.Unneutered, Notes = " "
        }));
        Assert.Null(cat.Draft!.NeuterDate);
        cat = await Result(Change(cat));
        published = await PublicDetail();
        Assert.Equal("unknown", published.GetProperty("gender").GetString());
        foreach (var field in new[] { "adoptable", "neuterDate", "notes" })
            Assert.False(published.TryGetProperty(field, out _));
        Assert.False((await PublicCard()).TryGetProperty("adoptable", out _));
    }

    [Fact]
    public async Task RemovingAllPhotosReturnsNoCoverAndWithdrawsOldMedia()
    {
        await SignIn();
        using var guest = Client();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Store>();
        var campus = await db.Campuses.SingleAsync();
        var photo = await Photo();
        var cat = await NewCat();
        var draft = cat.Draft! with { Name = "留白", CampusId = campus.Id, CoatColor = "unknown", PhotoIds = [photo], Location = "图书馆" };
        cat = await Result(Save(cat, draft));
        cat = await Result(Change(cat));
        cat = await Result(Save(cat, draft with { PhotoIds = [], Location = "　 " }));
        Assert.Equal(photo, cat.Published!.CoverId);
        // A photo-less record needs neither local nor OSS media, even during an outage.
        await db.Set<Settings>().ExecuteUpdateAsync(s => s.SetProperty(x => x.ImageProvider, "oss"));
        cat = await Result(Change(cat));

        var detail = (await guest.GetFromJsonAsync<Detail>("/api/v1/cats/" + cat.Id))!;
        var list = (await guest.GetFromJsonAsync<CatPage>("/api/v1/cats"))!;
        Assert.Null(detail.CoverId);
        Assert.Empty(detail.PhotoIds);
        Assert.Null(detail.PhotoUrls);
        Assert.False((await guest.GetFromJsonAsync<JsonElement>("/api/v1/cats/" + cat.Id)).TryGetProperty("location", out _));
        var card = Assert.Single(list.Items);
        Assert.Null(card.CoverId);
        Assert.Null(card.CoverUrl);
        var cover = await guest.GetAsync("/api/v1/media/00000000-0000-4000-8000-000000000000/share");
        cover.EnsureSuccessStatusCode();
        Assert.Equal("image/jpeg", cover.Content.Headers.ContentType!.MediaType);
        Assert.Equal(await guest.GetByteArrayAsync("/api/v1/media/default-cover"), await cover.Content.ReadAsByteArrayAsync());
        Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync($"/api/v1/media/{photo}/detail")).StatusCode);
        cat = await Result(Change(cat, "unpublish"));
        Assert.Empty(cat.Draft!.PhotoIds);
    }
}
