using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class CatRelationNames : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "valid_relation_roles",
                table: "CatRelations");

            migrationBuilder.AddColumn<string>(
                name: "Label",
                table: "CatRelations",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReverseLabel",
                table: "CatRelations",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "valid_relation_roles",
                table: "CatRelations",
                sql: "(\n    (\n        (\"Type\" IN ('father', 'mother', 'parent') AND \"ReverseType\" IN ('son', 'daughter', 'child'))\n        OR (\"ReverseType\" IN ('father', 'mother', 'parent') AND \"Type\" IN ('son', 'daughter', 'child'))\n        OR (\"Type\" IN ('sibling', 'playmate') AND \"ReverseType\" = \"Type\")\n    )\n    AND \"Label\" IS NULL AND \"ReverseLabel\" IS NULL\n)\nOR (\n    \"Type\" = 'custom' AND \"ReverseType\" = 'custom' AND \"Label\" IS NOT NULL\n    AND length(btrim(\"Label\")) > 0\n    AND (\"ReverseLabel\" IS NULL OR length(btrim(\"ReverseLabel\")) > 0)\n)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "valid_relation_roles",
                table: "CatRelations");

            migrationBuilder.DropColumn(
                name: "Label",
                table: "CatRelations");

            migrationBuilder.DropColumn(
                name: "ReverseLabel",
                table: "CatRelations");

            migrationBuilder.AddCheckConstraint(
                name: "valid_relation_roles",
                table: "CatRelations",
                sql: "(\"Type\" IN ('father', 'mother', 'parent') AND \"ReverseType\" IN ('son', 'daughter', 'child'))\nOR (\"ReverseType\" IN ('father', 'mother', 'parent') AND \"Type\" IN ('son', 'daughter', 'child'))\nOR (\"Type\" = 'sibling' AND \"ReverseType\" = 'sibling')");
        }
    }
}
