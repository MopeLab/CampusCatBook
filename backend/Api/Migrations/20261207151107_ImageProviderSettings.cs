using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class ImageProviderSettings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "ImageCacheEnabled",
                table: "Settings",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<int>(
                name: "ImageCacheSeconds",
                table: "Settings",
                type: "integer",
                nullable: false,
                defaultValue: 300);

            migrationBuilder.AddColumn<string>(
                name: "ImageProvider",
                table: "Settings",
                type: "text",
                nullable: false,
                defaultValue: "local");

        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ImageCacheEnabled",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "ImageCacheSeconds",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "ImageProvider",
                table: "Settings");
        }
    }
}
