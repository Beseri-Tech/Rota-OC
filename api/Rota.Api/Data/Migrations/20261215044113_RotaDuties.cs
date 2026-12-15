using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Rota.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RotaDuties : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_shift_assignments",
                table: "shift_assignments");

            migrationBuilder.AddColumn<int>(
                name: "Slot",
                table: "shift_assignments",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "Duty",
                table: "rota_periods",
                type: "integer",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.AddColumn<string>(
                name: "Department",
                table: "people",
                type: "character varying(8)",
                maxLength: 8,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Duty",
                table: "people",
                type: "integer",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.AddColumn<int>(
                name: "ManagesDuties",
                table: "people",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddPrimaryKey(
                name: "PK_shift_assignments",
                table: "shift_assignments",
                columns: new[] { "RunId", "Slot", "Date" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_shift_assignments",
                table: "shift_assignments");

            migrationBuilder.DropColumn(
                name: "Slot",
                table: "shift_assignments");

            migrationBuilder.DropColumn(
                name: "Duty",
                table: "rota_periods");

            migrationBuilder.DropColumn(
                name: "Department",
                table: "people");

            migrationBuilder.DropColumn(
                name: "Duty",
                table: "people");

            migrationBuilder.DropColumn(
                name: "ManagesDuties",
                table: "people");

            migrationBuilder.AddPrimaryKey(
                name: "PK_shift_assignments",
                table: "shift_assignments",
                columns: new[] { "RunId", "Date" });
        }
    }
}
