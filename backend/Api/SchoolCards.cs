using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

internal static class SchoolCards
{
    public const string DefaultNoticeTitle = "注意事项";
    public const string DefaultAboutTitle = "关于校猫志";
    public const string DefaultAboutBody = """[{"text":"校猫志是由校园猫协维护的猫咪图鉴。你可以搜索、查看和分享校园猫咪的档案。"}]""";
    const int MaxRuns = 256;
    const int MaxText = 4000;
    static readonly HashSet<string> Marks = ["bold", "italic", "underline", "strike"];
    static readonly JsonSerializerOptions Json = new(JsonSerializerOptions.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    internal sealed record Run(string Text,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string[]? Marks = null);
    internal sealed record Card(string Title, Run[] Body);
    internal sealed record LogoChoice(string Mode, Guid? Id);
    internal sealed record Input(long ExpectedVersion, Card Notice, Card About, LogoChoice? AboutLogo, Contact? Contact);
    internal sealed record Contact(string Text, string CopyText, Guid? ImageId);
    internal static Contact ContactCard(Settings s) => new(s.ContactText, s.CopyText, s.ContactImageId);

    public static void Map(RouteGroupBuilder staff)
    {
        staff.MapGet("/school-cards", async (Store db, CancellationToken ct) =>
            View(await db.Set<Settings>().AsNoTracking().SingleAsync(ct)));
        staff.MapPut("/school-cards", Update);
    }

    public static Card Notice(Settings settings) => new(settings.NoticeTitle, JsonSerializer.Deserialize<Run[]>(settings.NoticeBody, Json)!);
    public static Card About(Settings settings) => new(settings.AboutTitle, JsonSerializer.Deserialize<Run[]>(settings.AboutBody, Json)!);

    static object View(Settings settings) => new
    {
        settings.Version, notice = Notice(settings), about = About(settings),
        contact = ContactCard(settings), schoolLogoId = settings.LogoId,
        aboutLogo = new LogoChoice(settings.AboutLogoId != null ? "custom" : settings.UseSchoolLogoOnAbout ? "school" : "none", settings.AboutLogoId)
    };

    static bool Valid(Card? card) => card?.Title is { } title && title.Trim().EnumerateRunes().Count() is > 0 and <= 60 &&
        !title.Any(char.IsControl) && card.Body is { Length: <= MaxRuns } body &&
        body.All(run => run?.Text is { Length: > 0 } text && !text.Contains('\0') &&
            (run.Marks == null || (run.Marks.Length <= Marks.Count &&
                run.Marks.All(Marks.Contains) && run.Marks.Distinct().Count() == run.Marks.Length))) &&
        body.Sum(run => run.Text.EnumerateRunes().Count()) <= MaxText;

    static string SerializeBody(Card card) => JsonSerializer.Serialize(
        card.Body.Any(run => !string.IsNullOrWhiteSpace(run.Text)) ? card.Body : [], Json);

    static async Task<IResult> Update(Input input, Store db, ImageStorage images, HttpContext ctx)
    {
        var invalid = !Valid(input.Notice) ? "notice" : !Valid(input.About) ? "about" : null;
        if (invalid != null)
            return Auth.Error(ctx, 400, title: "标题须为 1 到 60 字，正文最多 4000 字、256 个格式片段，请检查格式", field: invalid);
        var logo = input.AboutLogo;
        if (logo != null && logo is not ({ Mode: "school" or "none", Id: null } or { Mode: "custom", Id: not null }))
            return Auth.Error(ctx, 400, title: "请选择有效的关于标识", field: "aboutLogo");

        var ct = ctx.RequestAborted;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlRawAsync("SELECT 1 FROM \"Settings\" FOR UPDATE", ct);
        var settings = await db.Set<Settings>().SingleAsync(ct);
        if (settings.Version != input.ExpectedVersion)
            return Auth.Error(ctx, 409, title: "学校配置已更新，请核对最新版本后重新保存");

        var actor = Catalog.Actor(ctx);
        if (logo?.Id is Guid id && id != settings.AboutLogoId)
        {
            var owner = ctx.User.IsInRole("Admin");
            if (!await db.Assets.AnyAsync(a => a.Id == id && a.Purpose == Media.AboutLogoPurpose && (owner || a.Author == actor), ct) ||
                !await Media.LogoReady(images.LocalStore, id, ct))
                return Auth.Error(ctx, 400, title: "关于标识不可用，请重新上传", field: "aboutLogo");
        }

        var contact = input.Contact ?? ContactCard(settings);
        if (contact.Text is not { Length: <= 2000 } || contact.CopyText is not { Length: <= 256 } ||
            contact.Text.Contains('\0') || contact.CopyText.Contains('\0'))
            return Auth.Error(ctx, 400, title: "联系说明最多 2000 字，可复制文字最多 256 字", field: "contact");
        if (contact.ImageId is Guid image && image != settings.ContactImageId &&
            (!await db.Assets.AnyAsync(a => a.Id == image && a.Purpose == "contact" && a.Author == actor, ct) ||
             !await images.LocalStore.Exists(image, "contact.jpg", ct)))
            return Auth.Error(ctx, 400, title: "联系图片不可用，请重新上传", field: "contact");

        var next = settings with
        {
            Version = settings.Version + 1,
            ContactText = contact.Text.Trim(), CopyText = contact.CopyText.Trim(), ContactImageId = contact.ImageId,
            NoticeTitle = input.Notice.Title.Trim(),
            NoticeBody = SerializeBody(input.Notice),
            AboutTitle = input.About.Title.Trim(),
            AboutBody = SerializeBody(input.About),
            AboutLogoId = logo == null ? settings.AboutLogoId : logo.Id,
            UseSchoolLogoOnAbout = logo == null ? settings.UseSchoolLogoOnAbout : logo.Mode == "school"
        };
        db.Entry(settings).CurrentValues.SetValues(next);
        db.Add(new Audit(Guid.NewGuid(), Guid.Empty, actor, "school_cards.update", next.Version, DateTime.UtcNow));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Ok(View(next));
    }
}
