using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

internal static class SchoolCards
{
    public const string DefaultNoticeTitle = "注意事项";
    public const string DefaultAboutTitle = "关于校猫志";
    public const string DefaultAboutBody = """[{"text":"校猫志是由校园猫协维护的猫咪图鉴。你可以搜索、查看和分享校园猫咪的档案。"}]""";
    static readonly string? DefaultText = JsonSerializer.Deserialize<Run[]>(DefaultAboutBody, JsonSerializerOptions.Web)![0].Text;
    const int MaxRuns = 256;
    const int MaxText = 4000;
    static readonly HashSet<string> Marks = ["bold", "italic", "underline", "strike", "copy"];
    static readonly JsonSerializerOptions Json = new(JsonSerializerOptions.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    internal sealed record Run(
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Text = null,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Guid? ImageId = null,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string[]? Marks = null);
    internal sealed record Card(string Title, Run[] Body);
    internal sealed record LogoChoice(string Mode, Guid? Id);
    internal sealed record Input(long ExpectedVersion, Card? Notice, Card? About, LogoChoice? AboutLogo, Contact? Contact, Sections? Sections);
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

    internal sealed record Sections(Card[] Home, Card[] About)
    {
        public HashSet<Guid> Images() => Home.Concat(About).SelectMany(c => c.Body)
            .Where(r => r.ImageId.HasValue).Select(r => r.ImageId!.Value).ToHashSet();
    }

    public static Sections Read(Settings s)
    {
        if (s.CardSections != null) return JsonSerializer.Deserialize<Sections>(s.CardSections, Json)!;
        var notice = Notice(s);
        var about = About(s);
        if (about.Title == DefaultAboutTitle && about.Body is [{ Text: var text, Marks: null }] &&
            text == DefaultText)
            about = about with { Title = "关于" };
        List<Card> cards = [about];
        List<Run> contact = [];
        if (s.ContactText.Length > 0) contact.Add(new(s.ContactText));
        if (s.ContactImageId is Guid id) contact.Add(new(ImageId: id));
        if (s.CopyText.Length > 0)
        {
            if (contact.Count > 0) contact.Add(new("\n"));
            contact.Add(new(s.CopyText, Marks: ["copy"]));
        }
        if (contact.Count > 0) cards.Add(new("联系我们", contact.ToArray()));
        return new(notice.Body.Length == 0 ? [] : [notice], cards.ToArray());
    }

    static object View(Settings settings) => new
    {
        settings.Version, sections = Read(settings), notice = Notice(settings), about = About(settings),
        contact = ContactCard(settings), schoolLogoId = settings.LogoId,
        aboutLogo = new LogoChoice(settings.AboutLogoId != null ? "custom" : settings.UseSchoolLogoOnAbout ? "school" : "none", settings.AboutLogoId)
    };

    static bool Valid(Card? card, bool modern = false) => card?.Title is { } title && title.Trim().EnumerateRunes().Count() is > 0 and <= 60 &&
        !title.Any(char.IsControl) && card.Body is { Length: <= MaxRuns } body &&
        body.All(run => modern && run is { ImageId: not null, Text: null, Marks: null } ||
            run is { ImageId: null, Text: { Length: > 0 } text } && !text.Contains('\0') &&
            (run.Marks == null || (run.Marks.Length <= Marks.Count &&
                run.Marks.All(m => Marks.Contains(m) && (modern || m != "copy")) &&
                run.Marks.Distinct().Count() == run.Marks.Length))) &&
        body.Sum(run => run.Text?.EnumerateRunes().Count() ?? 0) <= MaxText;

    static bool ValidArea(Card[]? cards) => cards is { Length: <= 12 } && cards.All(c => Valid(c, true)) &&
        cards.Sum(c => c.Body.Length) <= 768 && cards.Sum(c => c.Body.Count(r => r.ImageId != null)) <= 24;

    static Card[] Normalize(Card[] cards) => cards.Select(c => c with { Title = c.Title.Trim() }).ToArray();

    // Older readers understand only the first card and four text decorations.
    static Card Legacy(Card? card, string fallback) => card == null ? new(fallback, []) :
        new(card.Title, card.Body.Where(r => r.Text != null).Select(r => new Run(r.Text,
            Marks: r.Marks?.Where(m => m != "copy").ToArray())).ToArray());

    static string SerializeBody(Card card) => JsonSerializer.Serialize(
        card.Body.Any(run => !string.IsNullOrWhiteSpace(run.Text)) ? card.Body : [], Json);

    static async Task<IResult> Update(Input input, Store db, ImageStorage images, HttpContext ctx)
    {
        var sections = input.Sections;
        if (sections != null && (input.Notice != null || input.About != null || input.Contact != null ||
            !ValidArea(sections.Home) || !ValidArea(sections.About)))
            return Auth.Error(ctx, 400, title: "请检查卡片格式，每区最多 12 张、768 个片段和 24 张图片", field: "sections");
        var invalid = sections != null ? null : !Valid(input.Notice) ? "notice" : !Valid(input.About) ? "about" : null;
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

        if (sections == null && settings.CardSections != null)
            return Auth.Error(ctx, 409, title: "本校已启用自定义卡片，请更新客户端");

        var notice = input.Notice;
        var about = input.About;
        if (sections != null)
        {
            var added = sections.Images();
            added.ExceptWith(Read(settings).Images());
            if (added.Count > 0)
            {
                var owned = await db.Assets.CountAsync(a => added.Contains(a.Id) && a.Purpose == "contact" && a.Author == actor, ct);
                if (owned != added.Count)
                    return Auth.Error(ctx, 400, title: "卡片图片不可用，请重新上传", field: "sections");
                foreach (var imageId in added)
                    if (!await images.LocalStore.Exists(imageId, "contact.jpg", ct))
                        return Auth.Error(ctx, 400, title: "找不到卡片图片，请重新上传", field: "sections");
            }
            sections = new(Normalize(sections.Home), Normalize(sections.About));
            notice = Legacy(sections.Home.FirstOrDefault(), DefaultNoticeTitle);
            about = Legacy(sections.About.FirstOrDefault(), "关于");
        }
        var contact = sections != null ? new Contact("", "", null) : input.Contact ?? ContactCard(settings);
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
            CardSections = sections == null ? null : JsonSerializer.Serialize(sections, Json),
            NoticeTitle = notice!.Title.Trim(),
            NoticeBody = SerializeBody(notice),
            AboutTitle = about!.Title.Trim(),
            AboutBody = SerializeBody(about),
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
