using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using SkiaSharp;
using Xunit;

public partial class Flow
{
    [Fact]
    [Trait("Category", "Core")]
    public async Task GuestSubmissionsArePrivateAndUploadsAreSingleUse()
    {
        using var guest = Client();
        const string path = "/api/v1/submissions", inbox = Admin + "/submissions";
        async Task<HttpResponseMessage> Send(byte[] bytes)
        {
            using var form = new MultipartFormDataContent();
            form.Add(new ByteArrayContent(bytes), "file", "fake.jpg");
            return await guest.PostAsync(path + "/images", form);
        }
        Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync(inbox)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send([1, 2])).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await Send(new byte[10485760])).StatusCode);
        using var bmp = new SKBitmap(2200, 300);
        bmp.Erase(SKColors.White);
        using var png = bmp.Encode(SKEncodedImageFormat.Png, 100);
        var upload = (await Send(png.ToArray())).EnsureSuccessStatusCode();
        var id = (await upload.Content.ReadFromJsonAsync<Dictionary<string, Guid>>())!["id"];
        var input = new { kind = "app", title = "页面", content = "换行", contact = "QQ", images = new[] { id },
            diagnostics = new {
                renderer = "skyline", networkType = "wifi", screenWidth = "390", screenHeight = "844", pixelRatio = "3",
                windowWidth = "390", windowHeight = "753", screenTop = "91", statusBarHeight = "47",
                safeAreaWidth = "390", safeAreaHeight = "763", safeAreaLeft = "0", safeAreaTop = "47",
                safeAreaRight = "390", safeAreaBottom = "810", fontSizeSetting = "16", fontSizeScaleFactor = "1"
            } };
        foreach (var bad in new object[] {
            input with { kind = "other" }, input with { images = [id, id] },
            input with { images = Enumerable.Range(0, 10).Select(_ => Guid.NewGuid()).ToArray() },
            new { input.kind, input.title, input.content, diagnostics = new { openId = "private" } },
            new { input.kind, input.title, input.content, diagnostics = new { ssid = "private" } },
            new { input.kind, input.title, input.content, photoCredit = "访客" },
            new { kind = "known", location = "西门", photoCredit = new string('a', 61) },
            new { kind = "unknown", location = "南门", photoCredit = "甲\n乙" },
            new { kind = "known" }, new { kind = "other", title = "缺正文" } })
            Assert.Equal(HttpStatusCode.BadRequest, (await guest.PostAsJsonAsync(path, bad)).StatusCode);
        (await guest.PostAsJsonAsync(path, input)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await guest.PostAsJsonAsync(path, input)).StatusCode);
        (await guest.PostAsJsonAsync(path, new { kind = "unknown", location = "图书馆" })).EnsureSuccessStatusCode();
        var second = (await Send(png.ToArray())).EnsureSuccessStatusCode();
        var imageId = (await second.Content.ReadFromJsonAsync<Dictionary<string, Guid>>())!["id"];
        (await guest.PostAsJsonAsync(path, new { kind = "known", location = "北门", images = new[] { imageId },
            photoCredit = "  拍猫同学  ", contact = "private" })).EnsureSuccessStatusCode();
        var photo = inbox + "/images/" + id;
        Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync(photo)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync($"/api/v1/media/{id}/detail")).StatusCode);
        await SignIn();
        var list = (await client.GetFromJsonAsync<JsonObject>(inbox))!["items"]!;
        Assert.Equal("拍猫同学", list[0]!["photoCredit"]!.ToString());
        Assert.Equal("private", list[0]!["contact"]!.ToString());
        Assert.Equal(imageId, list[0]!["images"]![0]!.GetValue<Guid>());
        Assert.Equal("图书馆", list[1]!["location"]!.ToString());
        Assert.Null(list[1]!["photoCredit"]);
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(input.diagnostics)),
            list[2]!["diagnostics"]));
        var result = await client.GetAsync(photo);
        Assert.True(result.Headers.CacheControl!.NoStore);
        using var image = SKBitmap.Decode(await result.Content.ReadAsByteArrayAsync());
        Assert.Equal(1800, image.Width);
    }
}
