using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class CoatGroups : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE "Revisions" SET "CoatColor" = 'orange' WHERE "CoatColor" = 'orange-white';
                UPDATE "Revisions" SET "CoatColor" = 'calico' WHERE "CoatColor" = 'tortoiseshell';
                UPDATE "Settings" SET "Version" = "Version" + 1 WHERE "Id" = 1;
                """);

            migrationBuilder.DeleteData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "orange-white");

            migrationBuilder.DeleteData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "tortoiseshell");

            migrationBuilder.AddColumn<string>(
                name: "Guide",
                table: "Coats",
                type: "text",
                nullable: false,
                defaultValue: "");

            migrationBuilder.UpdateData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "black",
                columns: new[] { "Guide", "Position" },
                values: new object[] { "远看全身以黑色为主，少量白毛仍归黑色。", 3 });

            migrationBuilder.UpdateData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "black-white",
                columns: new[] { "Guide", "Position" },
                values: new object[] { "黑色和白色形成明显色块，包括奶牛猫和有明显白胸、白脚的黑猫。", 4 });

            migrationBuilder.UpdateData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "calico",
                columns: new[] { "Guide", "Label", "Position" },
                values: new object[] { "橘色和黑色交错成斑块，有无白色都归此类；也包括浅灰与奶油色交错的猫。", "三花／玳瑁", 2 });

            migrationBuilder.UpdateData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "orange",
                columns: new[] { "Guide", "Label" },
                values: new object[] { "橘或奶油色为主，包括橘白和带条纹的橘猫。", "橘系" });

            migrationBuilder.UpdateData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "other",
                column: "Guide",
                value: "能看清花色，但不符合前面的类型，例如少见的纯巧克力棕。");

            migrationBuilder.UpdateData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "tabby",
                columns: new[] { "Guide", "Label", "Position" },
                values: new object[] { "身上有明显条纹、旋纹或斑点，包括棕狸花、银虎斑和虎斑加白。", "虎斑", 1 });

            migrationBuilder.UpdateData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "unknown",
                column: "Guide",
                value: "照片或观察信息不足，暂时无法判断。");

            migrationBuilder.UpdateData(
                table: "Coats",
                keyColumn: "Code",
                keyValue: "white",
                columns: new[] { "Guide", "Position" },
                values: new object[] { "远看接近全白，只有很小的杂色斑也可归此类。", 5 });

            migrationBuilder.InsertData(
                table: "Coats",
                columns: new[] { "Code", "Guide", "Label", "Position" },
                values: new object[,]
                {
                    { "colorpoint", "身体浅，脸、耳朵、尾巴等部位明显较深；深色处带条纹也归此类。", "重点色", 7 },
                    { "gray", "有色部分以均匀的蓝灰或浅灰为主，可带白斑；有明显条纹的归虎斑。", "灰系", 6 }
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            throw new NotSupportedException("Coat groups must be rolled back from a pre-upgrade backup.");
        }
    }
}
