using SkiaSharp;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

public partial class Flow
{
    async Task<HttpResponseMessage> Upload(byte[] bytes)
    {
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(bytes), "file", "picture.jpg");
        return await client.PostAsync(Admin + "/media", form);
    }
    async Task<Guid> Photo()
    {
        using var bmp = new SKBitmap(960, 400);
        bmp.Erase(SKColors.Gold);
        using var encoded = bmp.Encode(SKEncodedImageFormat.Jpeg, 90);
        // EXIF orientation 6 (rotate clockwise).
        byte[] exif = Convert.FromHexString("FFE1002245786966000049492A0008000000010012010300010000000600000000000000");
        var response = await Upload([0xff, 0xd8, .. exif, .. encoded.ToArray()[2..]]);
        return (await response.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<Dictionary<string, Guid>>())!["id"];
    }
    [Fact]
    public async Task DraftMediaIsPrivateAndReencoded()
    {
        await SignIn();
        Assert.Equal(HttpStatusCode.BadRequest, (await Upload([1, 2, 3])).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await Upload(new byte[10485761])).StatusCode);
        var id = await Photo();
        var cat = await NewCat();
        (await Save(cat, cat.Draft! with { PhotoIds = [id] })).EnsureSuccessStatusCode();
        var path = "/media/" + id + "/card";
        using var guest = Client();
        Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync(Admin + path)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync("/api/v1" + path)).StatusCode);
        var photo = await client.GetByteArrayAsync(Admin + path);
        Assert.False(photo.AsSpan().IndexOf("Exif"u8) >= 0);
        using var decoded = SKBitmap.Decode(photo);
        Assert.Equal(480, decoded.Height);
        Assert.Equal(200, decoded.Width);
    }

    [Fact]
    public async Task ImageCacheSettingsApplyToPublicBytesAndRequireCurrentVersion()
    {
        const string path = Admin + "/image-settings";
        const string cover = "/api/v1/media/default-cover";
        using var guest = Client();
        Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync(path)).StatusCode);
        var initial = (await guest.GetAsync(cover)).Headers.CacheControl!;
        Assert.True(initial.Private);
        Assert.Equal(TimeSpan.FromMinutes(5), initial.MaxAge);

        await SignIn();
        var settings = (await client.GetFromJsonAsync<ImageSettingsView>(path))!;
        Assert.Equal("local", settings.Provider);
        var update = new { expectedVersion = settings.Version, provider = "local", cacheEnabled = false, cacheSeconds = 60 };
        (await client.PutAsJsonAsync(path, update)).EnsureSuccessStatusCode();
        Assert.True((await guest.GetAsync(cover)).Headers.CacheControl!.NoStore);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync(path, update)).StatusCode);
        (await client.PutAsJsonAsync(path, update with { expectedVersion = settings.Version + 1, cacheEnabled = true }))
            .EnsureSuccessStatusCode();
        Assert.Equal(TimeSpan.FromMinutes(1), (await guest.GetAsync(cover)).Headers.CacheControl!.MaxAge);
    }

    record ImageSettingsView(long Version, string Provider);

    [Fact]
    public async Task SchoolLogoUsesPersistentLocalStorageAndAnIndependentCache()
    {
        await SignIn();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Store>();
        // An unavailable cat-photo provider must have no effect on logos.
        await db.Database.ExecuteSqlRawAsync("UPDATE \"Settings\" SET \"ImageProvider\" = 'oss', \"ImageCacheEnabled\" = false");
        async Task<HttpResponseMessage> UploadLogo(int width)
        {
            using var bmp = new SKBitmap(width, 400);
            bmp.Erase(SKColors.SteelBlue);
            using var encoded = bmp.Encode(SKEncodedImageFormat.Png, 100);
            using var form = new MultipartFormDataContent();
            form.Add(new StringContent("logo"), "purpose");
            form.Add(new ByteArrayContent(encoded.ToArray()), "file", "logo.png");
            return await client.PostAsync(Admin + "/media", form);
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await UploadLogo(600)).StatusCode);
        var upload = (await UploadLogo(400)).EnsureSuccessStatusCode();
        var id = (await upload.Content.ReadFromJsonAsync<Dictionary<string, Guid>>())!["id"];
        var preview = (await client.GetAsync(upload.Headers.Location!)).EnsureSuccessStatusCode();
        Assert.True(preview.Headers.CacheControl!.NoStore);
        Assert.True(File.Exists(Path.Combine(root, id.ToString("N"), "logo.png")));

        using var guest = Client();
        var path = $"/api/v1/media/{id}/logo";
        Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync(path)).StatusCode);
        var school = (await client.GetFromJsonAsync<JsonObject>(Admin + "/settings"))!;
        var settings = school.Deserialize<SchoolInput>(JsonSerializerOptions.Web)! with
        { ExpectedVersion = school["version"]!.GetValue<long>(), LogoId = id };
        (await client.PutAsJsonAsync(Admin + "/settings", settings)).EnsureSuccessStatusCode();
        var config = (await guest.GetFromJsonAsync<JsonObject>("/api/v1/config"))!;
        Assert.Equal(id, config["logoId"]!.GetValue<Guid>());
        Assert.Equal(id, config["aboutLogoId"]!.GetValue<Guid>());

        var response = (await guest.GetAsync(path)).EnsureSuccessStatusCode();
        Assert.Equal("image/png", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal(TimeSpan.FromDays(1), response.Headers.CacheControl!.MaxAge);
        using var image = SKBitmap.Decode(await response.Content.ReadAsByteArrayAsync());
        Assert.Equal(256, image.Width);
        Assert.Equal(256, image.Height);
        using var conditional = new HttpRequestMessage(HttpMethod.Get, path);
        conditional.Headers.IfNoneMatch.Add(response.Headers.ETag!);
        Assert.Equal(HttpStatusCode.NotModified, (await guest.SendAsync(conditional)).StatusCode);
        Assert.Equal(path, (await guest.GetFromJsonAsync<JsonObject>(path + "/link"))!["url"]!.GetValue<string>());

        (await client.PutAsJsonAsync(Admin + "/settings", settings with { ExpectedVersion = settings.ExpectedVersion + 1, LogoId = null }))
            .EnsureSuccessStatusCode();
        using var stale = new HttpRequestMessage(HttpMethod.Get, path);
        stale.Headers.IfNoneMatch.Add(response.Headers.ETag!);
        var removed = await guest.SendAsync(stale);
        Assert.Equal(HttpStatusCode.NotFound, removed.StatusCode);
        Assert.True(removed.Headers.CacheControl!.NoStore);
    }
}
