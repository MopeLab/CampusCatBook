using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class CatRelationships : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "CatRelations",
                columns: table => new
                {
                    RevisionId = table.Column<Guid>(type: "uuid", nullable: false),
                    TargetCatId = table.Column<Guid>(type: "uuid", nullable: false),
                    Type = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    ReverseType = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CatRelations", x => new { x.RevisionId, x.TargetCatId });
                    table.CheckConstraint("valid_relation_roles", "(\"Type\" IN ('father', 'mother', 'parent') AND \"ReverseType\" IN ('son', 'daughter', 'child'))\nOR (\"ReverseType\" IN ('father', 'mother', 'parent') AND \"Type\" IN ('son', 'daughter', 'child'))\nOR (\"Type\" = 'sibling' AND \"ReverseType\" = 'sibling')");
                    table.ForeignKey(
                        name: "FK_CatRelations_Cats_TargetCatId",
                        column: x => x.TargetCatId,
                        principalTable: "Cats",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_CatRelations_Revisions_RevisionId",
                        column: x => x.RevisionId,
                        principalTable: "Revisions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_CatRelations_TargetCatId_RevisionId",
                table: "CatRelations",
                columns: new[] { "TargetCatId", "RevisionId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CatRelations");
        }
    }
}
