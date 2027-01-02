using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Rota.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class PositionAndAccess : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "OnRota",
                table: "people",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            // Position used to follow from the role: officers and admins were on call, supervisors and masters weren't.
            migrationBuilder.Sql("""UPDATE people SET "OnRota" = TRUE WHERE "Role" IN ('Officer', 'Admin');""");
            // Supervisors now run every rota; one limited to some rotas is an admin of those, not on call. Same rights as before.
            migrationBuilder.Sql("""UPDATE people SET "Role" = 'Admin' WHERE "Role" = 'Supervisor' AND "ManagesDuties" <> 0;""");

            migrationBuilder.AddCheckConstraint(
                name: "ck_people_on_rota",
                table: "people",
                sql: "\"Role\" <> 'Master' OR NOT \"OnRota\"");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Before, only supervisors could be off call; on-call supervisors stay supervisors and lose their position.
            migrationBuilder.Sql("""UPDATE people SET "Role" = 'Supervisor' WHERE "Role" = 'Admin' AND NOT "OnRota";""");

            migrationBuilder.DropCheckConstraint(
                name: "ck_people_on_rota",
                table: "people");

            migrationBuilder.DropColumn(
                name: "OnRota",
                table: "people");
        }
    }
}
