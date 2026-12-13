using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;

public static partial class Catalog
{
    const string ServerlessUsage = """
        用法：dotnet Api.dll import-serverless <导出文件|-> [--apply] [--actor 用户名]
            [--default-campus 目标校区名] [--campus 源校区=目标校区名]... [--backfill-relations]
        默认预览。--apply 将全部新档案写为草稿。- 表示从标准输入读取 UTF-8 JSON。
        默认操作人为 admin。目标校区须已启用，缺少校区可以留待后台补填。
        --backfill-relations 为此前导入且尚未编辑的草稿补录缺失关系。
        """;

    sealed record ServerlessOptions(string Source, bool Apply, bool BackfillRelations, string Actor, string? DefaultCampus,
        Dictionary<string, string> CampusMap);
    sealed record ServerlessRow(int Number, string SourceId, string SourceName, Guid CatId, JsonElement Data,
        string[] Aliases, string RelatedCats);

    internal static async Task<int> ImportServerless(IServiceProvider services, string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        if (args is ["--help"] or ["-h"])
        {
            Console.WriteLine(ServerlessUsage);
            return 0;
        }

        try
        {
            var options = ParseServerlessOptions(args);
            var rows = ReadServerlessRows(options.Source);
            await using var scope = services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<Store>();
            if ((await db.Database.GetPendingMigrationsAsync()).Any())
                throw new InvalidDataException("目标数据库需要先完成当前 API 版本的数据库升级。");

            await using var tx = await db.Database.BeginTransactionAsync(options.Apply
                ? IsolationLevel.ReadCommitted : IsolationLevel.RepeatableRead);
            if (options.Apply)
                await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(71804)");

            var users = scope.ServiceProvider.GetRequiredService<UserManager<IdentityUser<Guid>>>();
            var actor = await users.FindByNameAsync(options.Actor);
            if (actor == null || db.Entry(actor).Property<bool>("Disabled").CurrentValue ||
                !(await users.IsInRoleAsync(actor, "Admin") || await users.IsInRoleAsync(actor, "Editor")))
                throw new InvalidDataException($"请选择目标实例中已启用的管理员或编辑员（--actor {options.Actor}）。");

            var campuses = await db.Campuses.AsNoTracking().Where(c => c.Enabled).ToDictionaryAsync(c => c.SearchName);
            Campus RequireCampus(string name) => campuses.GetValueOrDefault(Search(name))
                ?? throw new InvalidDataException($"找不到启用的目标校区「{name}」。请先在后台设置校区。");
            var defaultCampus = options.DefaultCampus == null ? null : RequireCampus(options.DefaultCampus);
            var campusMap = options.CampusMap.ToDictionary(entry => entry.Key, entry => RequireCampus(entry.Value));

            var ids = rows.Select(row => row.CatId).ToArray();
            var existing = await db.Cats.Where(cat => ids.Contains(cat.Id)).Select(cat => cat.Id).ToHashSetAsync();
            var newCats = new List<Cat>();
            var report = new List<object>();
            var missingCampus = 0;
            foreach (var row in rows)
            {
                if (existing.Contains(row.CatId))
                {
                    report.Add(new { row.SourceId, row.SourceName, row.CatId, Action = "skip" });
                    continue;
                }

                try
                {
                    var (draft, campus, sourceCampus, unhandledFields) = ConvertServerlessRow(row,
                        campuses, campusMap, defaultCampus);
                    if (await ValidateDraft(db, draft) is { } error)
                        throw new InvalidDataException($"{error.Field} · {error.Title}");
                    if (campus == null) missingCampus++;
                    newCats.Add(new Cat { Id = row.CatId, Revisions = [Copy(draft, actor.Id)] });
                    report.Add(new
                    {
                        row.SourceId, row.SourceName, row.CatId, draft.Name, Action = options.Apply ? "created" : "preview",
                        SourceCampus = sourceCampus, Campus = campus?.Name, draft.CoatColor, draft.LifeStatus,
                        UnhandledFields = unhandledFields
                    });
                }
                catch (InvalidDataException ex)
                {
                    throw new InvalidDataException($"第 {row.Number} 条（{row.SourceId}）{ex.Message}", ex);
                }
            }

            var relations = await PlanServerlessRelations(db, rows, newCats, existing, options);
            if (options.Apply && (newCats.Count > 0 || relations.BackfilledDrafts.Length > 0))
            {
                var revisions = newCats.SelectMany(cat => cat.Revisions).ToArray();
                foreach (var id in revisions.Select(rev => rev.CampusId).OfType<Guid>().Distinct().Order())
                {
                    var updated = await db.Database.ExecuteSqlAsync($"""
                        UPDATE "Campuses" SET "EverUsed"=true WHERE "Id"={id} AND "Enabled"
                        """);
                    if (updated != 1) throw new InvalidDataException("目标校区在导入期间已停用或移除，请核对后重试。");
                }
                foreach (var value in revisions.Select(rev => rev.Temperament).OfType<string>().Distinct().Order(StringComparer.Ordinal))
                    await RememberTemperament(db, value);
                foreach (var cat in relations.BackfilledDrafts)
                {
                    cat.Version++;
                    cat.UpdatedAt = DateTime.UtcNow;
                    cat.Revisions.Single().Author = actor.Id;
                }
                db.Cats.AddRange(newCats);
                await db.SaveChangesAsync();
                await tx.CommitAsync();
            }

            Console.WriteLine(JsonSerializer.Serialize(new
            {
                Mode = options.Apply ? "apply" : "preview", Total = rows.Count, NewDrafts = newCats.Count,
                Skipped = existing.Count, MissingCampus = missingCampus, Cats = report,
                NewRelations = relations.Links.Count, BackfilledDrafts = relations.BackfilledDrafts.Length,
                relations.SkippedExistingRelations, Relations = relations.Links, UnresolvedRelations = relations.Unresolved
            }, new JsonSerializerOptions(JsonSerializerDefaults.Web)
            {
                Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, WriteIndented = true
            }));
            return 0;
        }
        catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException or DecoderFallbackException)
        {
            Console.Error.WriteLine(ex.Message);
            return 1;
        }
        catch (PostgresException ex)
        {
            Console.Error.WriteLine($"数据库拒绝导入（SQLSTATE {ex.SqlState}）。");
            return 1;
        }
        catch (NpgsqlException)
        {
            Console.Error.WriteLine("数据库连接失败或超时，请检查目标实例。重新运行可核对本次写入结果。");
            return 1;
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException postgres)
        {
            Console.Error.WriteLine($"数据库拒绝保存档案（SQLSTATE {postgres.SqlState}）。");
            return 1;
        }
    }

    static ServerlessOptions ParseServerlessOptions(string[] args)
    {
        if (args.Length == 0 || args[0].StartsWith("--", StringComparison.Ordinal))
            throw new InvalidDataException(ServerlessUsage);
        var apply = false;
        var backfillRelations = false;
        var actor = "admin";
        string? defaultCampus = null;
        var campuses = new Dictionary<string, string>();
        for (var i = 1; i < args.Length; i++)
        {
            var option = args[i];
            string Value()
            {
                if (i + 1 == args.Length || args[i + 1].StartsWith("--", StringComparison.Ordinal) ||
                    string.IsNullOrWhiteSpace(args[i + 1]))
                    throw new InvalidDataException($"缺少 {option} 的值。");
                return args[++i].Trim();
            }

            switch (option)
            {
                case "--apply": apply = true; break;
                case "--backfill-relations": backfillRelations = true; break;
                case "--actor": actor = Value(); break;
                case "--default-campus": defaultCampus = Value(); break;
                case "--campus":
                    var parts = Value().Split('=', 2, StringSplitOptions.TrimEntries);
                    if (parts.Length != 2 || parts.Any(string.IsNullOrWhiteSpace))
                        throw new InvalidDataException("请使用 --campus 源校区=目标校区名。");
                    if (!campuses.TryAdd(Search(parts[0]), parts[1]))
                        throw new InvalidDataException($"校区映射重复「{parts[0]}」。");
                    break;
                default: throw new InvalidDataException($"无法识别选项 {option}。");
            }
        }
        return new(args[0], apply, backfillRelations, actor, defaultCampus, campuses);
    }

    static List<ServerlessRow> ReadServerlessRows(string source)
    {
        using var input = new StreamReader(source == "-" ? Console.OpenStandardInput() : File.OpenRead(source),
            new UTF8Encoding(false, true), detectEncodingFromByteOrderMarks: false);
        var rows = new List<ServerlessRow>();
        var ids = new HashSet<string>();
        void Add(JsonElement data, int number)
        {
            if (data.ValueKind != JsonValueKind.Object || !data.TryGetProperty("_id", out var id))
                throw new InvalidDataException($"第 {number} 条缺少 _id。");
            if (id.ValueKind == JsonValueKind.Object && id.TryGetProperty("$oid", out var oid)) id = oid;
            var value = id.ValueKind == JsonValueKind.String ? id.GetString() : null;
            if (value == null || value.Length != 24 || !value.All(Uri.IsHexDigit))
                throw new InvalidDataException($"第 {number} 条的 _id 必须为 24 位十六进制 ObjectId。");
            value = value.ToLowerInvariant();
            if (!ids.Add(value)) throw new InvalidDataException($"第 {number} 条的 _id 重复（{value}）。");
            if (!data.TryGetProperty("name", out var name) || name.ValueKind != JsonValueKind.String ||
                string.IsNullOrWhiteSpace(name.GetString()))
                throw new InvalidDataException($"第 {number} 条（{value}）缺少有效主名。");

            // Use a namespaced UUIDv8 so reruns and later photo imports can identify this cat by ObjectId.
            var hash = SHA256.HashData(Encoding.UTF8.GetBytes("CampusCatBook:EMAS:SCCAPKU:" + value));
            hash[6] = (byte)((hash[6] & 0x0f) | 0x80);
            hash[8] = (byte)((hash[8] & 0x3f) | 0x80);
            try
            {
                var sourceName = name.GetString()!;
                var aliases = new[] { ReadServerlessText(data, "nickName"), ReadServerlessText(data, "nickname") }
                    .SelectMany(alias => alias.Split(['、', '，', ',', '；', ';', '\r', '\n'],
                        StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
                    .Where(alias => Search(alias) != Search(sourceName)).DistinctBy(Search).ToArray();
                rows.Add(new(number, value, sourceName, new Guid(hash.AsSpan(0, 16), bigEndian: true),
                    data.Clone(), aliases, ReadServerlessText(data, "relatedCats")));
            }
            catch (InvalidDataException ex)
            {
                throw new InvalidDataException($"第 {number} 条（{value}）{ex.Message}", ex);
            }
        }

        var number = 0;
        while (input.ReadLine() is { } raw)
        {
            var line = (++number == 1 ? raw.TrimStart('\uFEFF') : raw).Trim();
            if (line.Length == 0) continue;
            try
            {
                if (rows.Count == 0 && line.StartsWith('['))
                {
                    using var array = JsonDocument.Parse(line + "\n" + input.ReadToEnd());
                    foreach (var item in array.RootElement.EnumerateArray()) Add(item, rows.Count + 1);
                    break;
                }
                using var doc = JsonDocument.Parse(line);
                Add(doc.RootElement, number);
            }
            catch (JsonException ex)
            {
                throw new InvalidDataException($"第 {number + ex.LineNumber.GetValueOrDefault()} 行的 JSON 无效（行内字节位置 {ex.BytePositionInLine}）。", ex);
            }
        }
        if (rows.Count == 0) throw new InvalidDataException("导出文件没有档案。");
        return rows;
    }

    static string ReadServerlessText(JsonElement data, string key)
    {
        if (!data.TryGetProperty(key, out var value) || value.ValueKind == JsonValueKind.Null) return "";
        if (value.ValueKind != JsonValueKind.String) throw new InvalidDataException($"字段 {key} 需要文本值。");
        return value.GetString()!.Trim();
    }

    static (Draft Draft, Campus? Campus, string? SourceCampus, string[] UnhandledFields) ConvertServerlessRow(
        ServerlessRow row, Dictionary<string, Campus> campuses, Dictionary<string, Campus> campusMap, Campus? defaultCampus)
    {
        var handled = new HashSet<string>
        {
            "_id", "addPhotoNumber", "audioNumber", "addAudioNumber", "lastEditAdministrator", "lastEditTime",
            "name", "nickName", "nickname", "relatedCats"
        };
        string Read(string key)
        {
            handled.Add(key);
            return ReadServerlessText(row.Data, key);
        }

        var fields = new List<CustomField>();
        void Field(string label, string value)
        {
            if (value.Length > 0) fields.Add(new(label, value));
        }

        var originalCampus = Read("campus");
        var campusKey = Search(originalCampus);
        var campusLabel = campusKey switch { "WUCHENG" => "坞城", "DONGSHAN" => "东山", _ => originalCampus };
        var campus = campusKey == "" ? defaultCampus
            : campusMap.GetValueOrDefault(campusKey) ?? campuses.GetValueOrDefault(campusKey)
                ?? campuses.GetValueOrDefault(Search(campusLabel));
        if (campus == null) Field("原校区", originalCampus);

        var status = Read("status") switch
        {
            "健康" => CatLifeStatus.Healthy,
            "送养" => CatLifeStatus.Adopted,
            "失踪" => CatLifeStatus.Missing,
            "离世" => CatLifeStatus.Deceased,
            "送医" => CatLifeStatus.Hospitalized,
            var value => throw new InvalidDataException($"无法识别原状况「{value}」。")
        };
        var neuter = Read("isSterilization") switch
        {
            "已绝育" => CatNeuterStatus.Neutered,
            "未绝育" => CatNeuterStatus.Unneutered,
            "" or "未知" => CatNeuterStatus.Unknown,
            var value => throw new InvalidDataException($"无法识别原绝育情况「{value}」。")
        };

        var classification = Read("classification");
        var fur = Read("furColor");
        var coat = classification switch
        {
            "橘猫及橘白" => "orange",
            "狸花" => "tabby",
            "玳瑁及三花" => "calico",
            "奶牛" => "black-white",
            "纯色" when fur.StartsWith('白') || fur.StartsWith("纯白", StringComparison.Ordinal) => "white",
            "纯色" when fur.StartsWith('黑') || fur.StartsWith("纯黑", StringComparison.Ordinal) => "black",
            "纯色" when fur is "蓝" or "蓝灰" or "灰" or "纯灰" => "gray",
            "纯色" when fur is "乳黄色" or "奶油色" => "orange",
            _ => "unknown"
        };
        Field("原毛色", fur);
        if (coat == "unknown") Field("原花色分类", classification);
        var sourceGender = Read("gender");
        var gender = sourceGender switch
        {
            "公" => CatGender.Male,
            "母" => CatGender.Female,
            "未知" => CatGender.Unknown,
            _ => null
        };
        if (gender == null) Field("性别", sourceGender);
        var adoption = Read("isAdoption");
        var adoptable = adoption == "待领养" && CatLifeStatus.AllowsAdoption(status);
        if (adoption != "待领养") Field("领养情况", adoption);
        Field("出生时间", Read("birthTime"));
        var sterilizationTime = Read("sterilizationTime");
        DateOnly? neuterDate = neuter == CatNeuterStatus.Neutered && ParseServerlessDate(sterilizationTime, out var date)
            ? date : null;
        if (neuterDate == null) Field("绝育时间", sterilizationTime);
        Field("首次目击时间", Read("firstSightingTime"));
        Field("首次目击地点", Read("firstSightingLocation"));
        var notes = Read("notes");
        Field("原关联猫咪", row.RelatedCats);
        Field("原关系说明", Read("relationship"));

        DateOnly? statusDate = null;
        void StatusDate(string label, string value, string forStatus)
        {
            if (status == forStatus && ParseServerlessDate(value, out var parsed))
                statusDate = parsed;
            else
                Field(label, value);
        }
        StatusDate("送养时间", Read("deliveryTime"), CatLifeStatus.Adopted);
        StatusDate("失踪时间", Read("missingTime"), CatLifeStatus.Missing);
        StatusDate("离世时间", Read("deathTime"), CatLifeStatus.Deceased);
        var deathReason = Read("deathReason");
        if (status != CatLifeStatus.Deceased) Field("离世原因", deathReason);

        var draft = new Draft(row.SourceName.Trim(), campus?.Id, coat, row.Aliases, [], Read("appearance"), Read("moreInformation"))
        {
            Location = Read("location"), Temperament = Read("character"), LifeStatus = status, NeuterStatus = neuter,
            Gender = gender, Adoptable = adoptable, NeuterDate = neuterDate, Notes = notes,
            StatusDate = statusDate, StatusNote = status == CatLifeStatus.Deceased ? deathReason : null,
            CustomFields = fields.ToArray()
        };
        var unhandled = row.Data.EnumerateObject().Select(property => property.Name).Where(key => !handled.Contains(key))
            .Distinct().Order(StringComparer.Ordinal).ToArray();
        return (draft, campus, originalCampus.Length == 0 ? null : originalCampus, unhandled);
    }

    static bool ParseServerlessDate(string value, out DateOnly date) =>
        DateOnly.TryParseExact(value, ["yyyy-M-d", "yyyy.M.d", "yyyy年M月d日"],
            CultureInfo.InvariantCulture, DateTimeStyles.None, out date);
}
