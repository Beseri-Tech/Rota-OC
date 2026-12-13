using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Rota.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class DirectPush : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Expo tokens are useless for direct sending: phones register their FCM/APNs token on the next launch.
            migrationBuilder.Sql("UPDATE devices SET \"PushToken\" = NULL WHERE \"PushToken\" LIKE 'Expo%Token[%';");

            migrationBuilder.AlterColumn<string>(
                name: "PushToken",
                table: "devices",
                type: "character varying(4096)",
                maxLength: 4096,
                nullable: true,
                oldClrType: typeof(string),
                oldType: "character varying(256)",
                oldMaxLength: 256,
                oldNullable: true);

            // Wakes the push sender at once (it LISTENs on "push"); one notify per insert statement.
            migrationBuilder.Sql("""
                CREATE FUNCTION notify_push() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN PERFORM pg_notify('push', ''); RETURN NULL; END $$;
                CREATE TRIGGER notifications_push AFTER INSERT ON notifications
                    FOR EACH STATEMENT EXECUTE FUNCTION notify_push();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP TRIGGER notifications_push ON notifications; DROP FUNCTION notify_push();");
            migrationBuilder.Sql("UPDATE devices SET \"PushToken\" = NULL WHERE length(\"PushToken\") > 256;");

            migrationBuilder.AlterColumn<string>(
                name: "PushToken",
                table: "devices",
                type: "character varying(256)",
                maxLength: 256,
                nullable: true,
                oldClrType: typeof(string),
                oldType: "character varying(4096)",
                oldMaxLength: 4096,
                oldNullable: true);
        }
    }
}
