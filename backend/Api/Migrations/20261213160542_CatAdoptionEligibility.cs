using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class CatAdoptionEligibility : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE "Revisions" SET "Adoptable" = false
                WHERE "Adoptable" AND "LifeStatus" IN ('adopted', 'deceased');
                """);

            migrationBuilder.AddCheckConstraint(
                name: "adoptable_requires_eligible_status",
                table: "Revisions",
                sql: "NOT \"Adoptable\" OR \"LifeStatus\" NOT IN ('adopted', 'deceased')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "adoptable_requires_eligible_status",
                table: "Revisions");
        }
    }
}
