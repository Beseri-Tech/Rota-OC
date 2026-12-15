using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Rota.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class NotificationPushedAt : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "PushedAt",
                table: "notifications",
                type: "timestamp with time zone",
                nullable: true);

            // Every alert that exists now counts as pushed, so the first run never pushes old ones.
            migrationBuilder.Sql("UPDATE notifications SET \"PushedAt\" = now();");

            migrationBuilder.CreateIndex(
                name: "IX_notifications_unpushed",
                table: "notifications",
                column: "Id",
                filter: "\"PushedAt\" IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_notifications_unpushed",
                table: "notifications");

            migrationBuilder.DropColumn(
                name: "PushedAt",
                table: "notifications");
        }
    }
}
