using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class CatLifeStatusAndCustomFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CustomFieldsJson",
                table: "Revisions",
                type: "jsonb",
                nullable: false,
                defaultValueSql: "'[]'::jsonb");

            migrationBuilder.AddColumn<string>(
                name: "LifeStatus",
                table: "Revisions",
                type: "character varying(12)",
                maxLength: 12,
                nullable: false,
                defaultValue: "healthy");

            migrationBuilder.AddColumn<DateOnly>(
                name: "StatusDate",
                table: "Revisions",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "StatusNote",
                table: "Revisions",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Revisions_LifeStatus",
                table: "Revisions",
                column: "LifeStatus",
                filter: "\"Live\"");

            migrationBuilder.AddCheckConstraint(
                name: "valid_life_status",
                table: "Revisions",
                sql: "\"LifeStatus\" IN ('healthy', 'hospitalized', 'missing', 'adopted', 'deceased')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Revisions_LifeStatus",
                table: "Revisions");

            migrationBuilder.DropCheckConstraint(
                name: "valid_life_status",
                table: "Revisions");

            migrationBuilder.DropColumn(
                name: "CustomFieldsJson",
                table: "Revisions");

            migrationBuilder.DropColumn(
                name: "LifeStatus",
                table: "Revisions");

            migrationBuilder.DropColumn(
                name: "StatusDate",
                table: "Revisions");

            migrationBuilder.DropColumn(
                name: "StatusNote",
                table: "Revisions");
        }
    }
}
