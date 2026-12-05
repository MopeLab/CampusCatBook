using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Api.Migrations
{
    /// <inheritdoc />
    public partial class Administration : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "CatId",
                table: "Audit",
                newName: "ObjectId");

            migrationBuilder.RenameIndex(
                name: "IX_Audit_CatId_Version",
                table: "Audit",
                newName: "IX_Audit_ObjectId_Version");

            migrationBuilder.AddColumn<long>(
                name: "AccountVersion",
                table: "AspNetUsers",
                type: "bigint",
                nullable: false,
                defaultValue: 1L);

            migrationBuilder.AddColumn<bool>(
                name: "Disabled",
                table: "AspNetUsers",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AccountVersion",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "Disabled",
                table: "AspNetUsers");

            migrationBuilder.RenameColumn(
                name: "ObjectId",
                table: "Audit",
                newName: "CatId");

            migrationBuilder.RenameIndex(
                name: "IX_Audit_ObjectId_Version",
                table: "Audit",
                newName: "IX_Audit_CatId_Version");
        }
    }
}
