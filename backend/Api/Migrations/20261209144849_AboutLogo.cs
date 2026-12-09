using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class AboutLogo : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "AboutLogoId",
                table: "Settings",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "UseSchoolLogoOnAbout",
                table: "Settings",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.UpdateData(
                table: "Settings",
                keyColumn: "Id",
                keyValue: 1,
                columns: new[] { "AboutLogoId", "UseSchoolLogoOnAbout" },
                values: new object[] { null, true });

            migrationBuilder.CreateIndex(
                name: "IX_Settings_AboutLogoId",
                table: "Settings",
                column: "AboutLogoId");

            migrationBuilder.AddForeignKey(
                name: "FK_Settings_Assets_AboutLogoId",
                table: "Settings",
                column: "AboutLogoId",
                principalTable: "Assets",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Settings_Assets_AboutLogoId",
                table: "Settings");

            migrationBuilder.DropIndex(
                name: "IX_Settings_AboutLogoId",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "AboutLogoId",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "UseSchoolLogoOnAbout",
                table: "Settings");
        }
    }
}
