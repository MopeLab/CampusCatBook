using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class SchoolCards : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AboutBody",
                table: "Settings",
                type: "jsonb",
                nullable: false,
                defaultValue: "[{\"text\":\"校猫志是由校园猫协维护的猫咪图鉴。你可以搜索、查看和分享校园猫咪的档案。\"}]");

            migrationBuilder.AddColumn<string>(
                name: "AboutTitle",
                table: "Settings",
                type: "character varying(60)",
                maxLength: 60,
                nullable: false,
                defaultValue: "关于校猫志");

            migrationBuilder.AddColumn<string>(
                name: "NoticeBody",
                table: "Settings",
                type: "jsonb",
                nullable: false,
                defaultValue: "[]");

            migrationBuilder.AddColumn<string>(
                name: "NoticeTitle",
                table: "Settings",
                type: "character varying(60)",
                maxLength: 60,
                nullable: false,
                defaultValue: "注意事项");

            migrationBuilder.UpdateData(
                table: "Settings",
                keyColumn: "Id",
                keyValue: 1,
                columns: new[] { "AboutBody", "AboutTitle", "NoticeBody", "NoticeTitle" },
                values: new object[] { "[{\"text\":\"校猫志是由校园猫协维护的猫咪图鉴。你可以搜索、查看和分享校园猫咪的档案。\"}]", "关于校猫志", "[]", "注意事项" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AboutBody",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "AboutTitle",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "NoticeBody",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "NoticeTitle",
                table: "Settings");
        }
    }
}
