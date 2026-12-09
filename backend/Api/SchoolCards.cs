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
    internal sealed record Input(long ExpectedVersion, Card Notice, Card About);

    public static void Map(RouteGroupBuilder staff)
    {
        staff.MapGet("/school-cards", async (Store db, CancellationToken ct) =>
            View(await db.Set<Settings>().AsNoTracking().SingleAsync(ct)));
        staff.MapPut("/school-cards", Update);
    }

    public static Card Notice(Settings settings) => new(settings.NoticeTitle, JsonSerializer.Deserialize<Run[]>(settings.NoticeBody, Json)!);
    public static Card About(Settings settings) => new(settings.AboutTitle, JsonSerializer.Deserialize<Run[]>(settings.AboutBody, Json)!);

    static object View(Settings settings) => new { settings.Version, notice = Notice(settings), about = About(settings) };

    static bool Valid(Card? card) => card?.Title is { } title && title.Trim().EnumerateRunes().Count() is > 0 and <= 60 &&
        !title.Any(char.IsControl) && card.Body is { Length: <= MaxRuns } body &&
        body.All(run => run?.Text is { Length: > 0 } text && !text.Contains('\0') &&
            (run.Marks == null || (run.Marks.Length <= Marks.Count &&
                run.Marks.All(Marks.Contains) && run.Marks.Distinct().Count() == run.Marks.Length))) &&
        body.Sum(run => run.Text.EnumerateRunes().Count()) <= MaxText;

    static string SerializeBody(Card card) => JsonSerializer.Serialize(
        card.Body.Any(run => !string.IsNullOrWhiteSpace(run.Text)) ? card.Body : [], Json);

    static async Task<IResult> Update(Input input, Store db, HttpContext ctx)
    {
        var invalid = !Valid(input.Notice) ? "notice" : !Valid(input.About) ? "about" : null;
        if (invalid != null)
            return Auth.Error(ctx, 400, title: "标题须为 1 到 60 字，正文最多 4000 字、256 个格式片段，请检查格式", field: invalid);

        var ct = ctx.RequestAborted;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlRawAsync("SELECT 1 FROM \"Settings\" FOR UPDATE", ct);
        var settings = await db.Set<Settings>().SingleAsync(ct);
        if (settings.Version != input.ExpectedVersion)
            return Auth.Error(ctx, 409, title: "学校配置已更新，请核对最新版本后重新保存");

        var next = settings with
        {
            Version = settings.Version + 1,
            NoticeTitle = input.Notice.Title.Trim(),
            NoticeBody = SerializeBody(input.Notice),
            AboutTitle = input.About.Title.Trim(),
            AboutBody = SerializeBody(input.About)
        };
        db.Entry(settings).CurrentValues.SetValues(next);
        db.Add(new Audit(Guid.NewGuid(), Guid.Empty, Catalog.Actor(ctx), "school_cards.update", next.Version, DateTime.UtcNow));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Ok(View(next));
    }
}
