using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class CatProfileDetails : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "Adoptable",
                table: "Revisions",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "Gender",
                table: "Revisions",
                type: "character varying(7)",
                maxLength: 7,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "NeuterDate",
                table: "Revisions",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Notes",
                table: "Revisions",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "neuter_date_requires_neutered",
                table: "Revisions",
                sql: "\"NeuterDate\" IS NULL OR \"NeuterStatus\" = 'neutered'");

            migrationBuilder.AddCheckConstraint(
                name: "valid_gender",
                table: "Revisions",
                sql: "\"Gender\" IN ('male', 'female', 'unknown')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "neuter_date_requires_neutered",
                table: "Revisions");

            migrationBuilder.DropCheckConstraint(
                name: "valid_gender",
                table: "Revisions");

            migrationBuilder.DropColumn(
                name: "Adoptable",
                table: "Revisions");

            migrationBuilder.DropColumn(
                name: "Gender",
                table: "Revisions");

            migrationBuilder.DropColumn(
                name: "NeuterDate",
                table: "Revisions");

            migrationBuilder.DropColumn(
                name: "Notes",
                table: "Revisions");
        }
    }
}
