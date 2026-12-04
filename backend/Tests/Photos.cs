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
}
