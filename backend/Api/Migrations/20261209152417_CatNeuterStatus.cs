using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class CatNeuterStatus : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "NeuterStatus",
                table: "Revisions",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "unknown");

            migrationBuilder.AddCheckConstraint(
                name: "valid_neuter_status",
                table: "Revisions",
                sql: "\"NeuterStatus\" IN ('neutered', 'unneutered', 'unknown')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "valid_neuter_status",
                table: "Revisions");

            migrationBuilder.DropColumn(
                name: "NeuterStatus",
                table: "Revisions");
        }
    }
}
