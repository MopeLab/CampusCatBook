using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class VisitorSubmissions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "ContactImageId",
                table: "Settings",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ContactText",
                table: "Settings",
                type: "text",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "CopyText",
                table: "Settings",
                type: "text",
                nullable: false,
                defaultValue: "");

            migrationBuilder.CreateTable(
                name: "Submission",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Kind = table.Column<string>(type: "text", nullable: false),
                    Title = table.Column<string>(type: "text", nullable: false),
                    Content = table.Column<string>(type: "text", nullable: false),
                    Location = table.Column<string>(type: "text", nullable: false),
                    Contact = table.Column<string>(type: "text", nullable: false),
                    Diagnostics = table.Column<string>(type: "jsonb", nullable: true),
                    Images = table.Column<Guid[]>(type: "uuid[]", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Submission", x => x.Id);
                });

            migrationBuilder.UpdateData(
                table: "Settings",
                keyColumn: "Id",
                keyValue: 1,
                columns: new[] { "ContactImageId", "ContactText", "CopyText" },
                values: new object[] { null, "", "" });

            migrationBuilder.CreateIndex(
                name: "IX_Settings_ContactImageId",
                table: "Settings",
                column: "ContactImageId");

            migrationBuilder.AddForeignKey(
                name: "FK_Settings_Assets_ContactImageId",
                table: "Settings",
                column: "ContactImageId",
                principalTable: "Assets",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Settings_Assets_ContactImageId",
                table: "Settings");

            migrationBuilder.DropTable(
                name: "Submission");

            migrationBuilder.DropIndex(
                name: "IX_Settings_ContactImageId",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "ContactImageId",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "ContactText",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "CopyText",
                table: "Settings");
        }
    }
}
