using SkiaSharp;
using System.Net;
using System.Net.Http.Json;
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
}
