using Microsoft.EntityFrameworkCore;
using Rota.Api.Auth;
using Rota.Api.Data;
using Rota.Api.Services;
using static Rota.Api.Endpoints.AdminEndpoints;

namespace Rota.Api.Endpoints;

/// <summary>Adds many people from a CSV file, each on one rota: first callers in a clinic and invited by email; second callers,
/// specialists and DSAs may come without a clinic or (as staff) without a sign-in.
/// The file is checked first; nothing is saved unless every row is valid.</summary>
public static class AdminImportEndpoints
{
    public const int MaxRows = 1000;

    /// <summary>Column headers (case-insensitive) and the Malay names also accepted.</summary>
    private static readonly Dictionary<string, string> Headers = new(StringComparer.OrdinalIgnoreCase)
    {
        ["name"] = "name", ["nama"] = "name",
        ["code"] = "code", ["kod"] = "code",
        ["email"] = "email", ["emel"] = "email",
        ["role"] = "role", ["peranan"] = "role",
        ["phone"] = "phone", ["telefon"] = "phone", ["no telefon"] = "phone",
        ["state"] = "state", ["negeri"] = "state",
        ["district"] = "district", ["daerah"] = "district",
        ["clinic"] = "clinic", ["klinik"] = "clinic",
        ["rota"] = "rota", ["duty"] = "rota",
        ["department"] = "department", ["dept"] = "department", ["jabatan"] = "department",
    };

    private static readonly string[] Place = ["state", "district", "clinic"];

    /// <summary>The headers of the downloadable template, in order.</summary>
    private static readonly string[] Template = ["Name", "Code", "Email", "Role", "Rota", "Department", "Phone", "State", "District", "Clinic"];

    private static bool IsNotOnCall(string? rota) => (rota ?? "").Trim().ToLowerInvariant() is "not on call" or "none";

    /// <summary>"First caller", "2nd", "Pakar"...; blank is a first caller.</summary>
    private static Duty? ParseRota(string? text) => (text ?? "").ToLowerInvariant().Replace("caller", "").Trim() switch
    {
        "" or "first" or "1st" or "primary" => Duty.Primary,
        "second" or "2nd" => Duty.Second,
        "specialist" or "pakar" => Duty.Specialist,
        "dsa" => Duty.Dsa,
        _ => null,
    };

    private static Department? ParseDepartment(string? text) => (text ?? "").ToLowerInvariant().Trim() switch
    {
        "omfs" => Department.Omfs,
        "paeds" or "paed" or "paediatric" or "paediatrics" or "pediatric" or "pediatrics" => Department.Paeds,
        _ => null,
    };

    public static void MapImportEndpoints(this RouteGroupBuilder admin)
    {
        admin.MapPost("/people/import", async (ImportPeopleRequest req, RotaDbContext db, Mailer mailer, HttpContext http,
            CancellationToken ct) =>
        {
            var (rows, fileErrors) = await CheckAsync(db, req.Csv ?? "", http.User.DutyMask(), ct);
            if (!req.Commit || fileErrors.Count > 0 || rows.Count == 0 || rows.Any(r => r.Errors.Count > 0))
                return Results.Ok(new ImportResultDto(rows.Select(r => r.ToDto()).ToList(), fileErrors, false, 0, 0, []));

            var codes = await NextCodeAsync(db, rows.Count(r => r.Code is null), ct, rows.Select(r => r.Code).OfType<string>());
            int order = await NextSortOrderAsync(db, ct), next = 0, invited = 0;
            var passwords = new List<IssuedPasswordDto>();

            foreach (var (row, i) in rows.Select((r, i) => (r, i)))
            {
                var person = new Person
                {
                    Name = row.Name, Code = row.Code ?? codes[next++], ClinicId = row.ClinicId, Phone = row.Phone, SortOrder = order + i,
                    Email = row.Email, Role = row.Role, Duty = row.Duty, Department = row.Department,
                    OnRota = row.OnRota,
                };
                db.People.Add(person);

                if (row.Email is null) continue;   // on the rota without a sign-in
                var invite = AdminAccountEndpoints.Invite(db, mailer, http, person);
                invited++;
                if (invite.TempPassword is { } temp) passwords.Add(new IssuedPasswordDto(row.Name, row.Email!, temp));
            }

            Mapping.Log(db, http, "person.import", null, new
            {
                added = rows.Select(r => new { r.Name, r.Code, r.Email, r.Clinic, r.Duty, r.Department }).ToList(), invited,
            });
            await db.SaveChangesAsync(ct);
            return Results.Ok(new ImportResultDto(rows.Select(r => r.ToDto()).ToList(), [], true, rows.Count, invited, passwords));
        });
    }

    private sealed class Row
    {
        public int Line;
        public string Name = "";
        public string? Code, Email, Phone, State, District, Clinic;
        public AccountRole Role = AccountRole.Officer;
        public string? RoleText, RotaText, DepartmentText;
        public Duty Duty = Duty.Primary;
        public bool OnRota = true;
        public Department? Department;
        public Guid? ClinicId;
        public List<ImportErrorDto> Errors = [];

        public ImportRowDto ToDto() => new(Line, Name, Code, Email, Email is null ? null : Role, Phone, State, District, Clinic, Errors,
            Duty, Department, OnRota);
    }

    /// <summary>Spreadsheet column letter for a 0-based index: 0 = A, 25 = Z, 26 = AA.</summary>
    public static string ColumnLetter(int index)
    {
        var letters = "";
        for (int n = index + 1; n > 0; n = (n - 1) / 26) letters = (char)('A' + (n - 1) % 26) + letters;
        return letters;
    }

    private static async Task<(List<Row> Rows, List<string> FileErrors)> CheckAsync(RotaDbContext db, string csv, Duty? mine,
        CancellationToken ct)
    {
        var lines = Csv.Read(csv);
        if (lines.Count == 0) return ([], ["The file is empty."]);

        // Header -> column index; unknown columns are ignored.
        var header = lines[0].Fields;
        var columns = new Dictionary<string, int>();
        foreach (var (name, i) in header.Select((h, i) => (h, i)))
            if (Headers.TryGetValue(name.Trim(), out var key)) columns.TryAdd(key, i);
        // Without a Rota column everyone is a first caller, who needs a clinic.
        var missing = (columns.ContainsKey("rota") ? ["name"] : new[] { "name" }.Concat(Place)).Where(c => !columns.ContainsKey(c)).ToList();
        if (missing.Count > 0)
        {
            var found = header.Where(h => h.Length > 0).ToList();
            return ([], [$"Missing column(s): {string.Join(", ", missing)}. The first row should be the headers "
                + $"{string.Join(", ", Template)}"
                + (found.Count > 0 ? $", but it is: {string.Join(", ", found)}." : ", but it is blank.")
                + " Download the template for the expected headers."]);
        }
        if (lines.Count - 1 > MaxRows) return ([], [$"Too many people ({lines.Count - 1}, max {MaxRows}). Split the file."]);

        string? Field(string[] fields, string key) =>
            columns.TryGetValue(key, out int i) && i < fields.Length ? Clean(fields[i]) : null;

        // Every problem names the cell: the column's header as written in the file and its letter.
        void Error(Row r, string key, string message)
        {
            int i = columns.TryGetValue(key, out int c) ? c : 0;
            r.Errors.Add(new ImportErrorDto(header[i], ColumnLetter(i), message));
        }

        var rows = lines.Skip(1).Select(l => new Row
        {
            Line = l.Line, Name = Field(l.Fields, "name") ?? "", Code = Field(l.Fields, "code"),
            Email = Field(l.Fields, "email") is { } e ? AuthEndpoints.NormalizeEmail(e) : null, RoleText = Field(l.Fields, "role"),
            Phone = Field(l.Fields, "phone"), State = Field(l.Fields, "state"), District = Field(l.Fields, "district"),
            Clinic = Field(l.Fields, "clinic"), RotaText = Field(l.Fields, "rota"), DepartmentText = Field(l.Fields, "department"),
        }).ToList();
        if (rows.Count == 0) return ([], ["The file has a header but no people."]);

        var names = (await db.People.Select(p => p.Name).ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var codes = (await db.People.Select(p => p.Code).ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var emails = (await db.People.IgnoreQueryFilters().Select(a => a.Email).ToListAsync(ct)).ToHashSet();
        var clinics = await db.Clinics.Include(c => c.District).ThenInclude(d => d!.State).ToListAsync(ct);
        var states = await db.States.Select(s => s.Name).OrderBy(n => n).ToListAsync(ct);
        var districts = await db.Districts.Include(d => d.State).ToListAsync(ct);

        // First row each value appears on, to flag repeats within the file.
        var seenNames = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var seenCodes = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var seenEmails = new Dictionary<string, int>();

        foreach (var r in rows)
        {
            if (r.Name.Length == 0) Error(r, "name", "Name is required.");
            else if (r.Name.Length > 200) Error(r, "name", "Name is too long (max 200 characters).");
            else if (names.Contains(r.Name)) Error(r, "name", $"{r.Name} is already in the people list.");
            else if (!seenNames.TryAdd(r.Name, r.Line)) Error(r, "name", $"Same name as row {seenNames[r.Name]}.");

            if (r.Code is { } code)
            {
                if (code.Length > 32) Error(r, "code", "Code is too long (max 32 characters).");
                else if (codes.Contains(code)) Error(r, "code", $"Code {code} is already used by someone else.");
                else if (!seenCodes.TryAdd(code, r.Line)) Error(r, "code", $"Same code as row {seenCodes[code]}.");
            }

            AccountRole? role = (r.RoleText ?? "").ToLowerInvariant() switch
            {
                "" or "staff" or "officer" => AccountRole.Officer,
                "admin" => AccountRole.Admin,
                "supervisor" => AccountRole.Supervisor,
                _ => null,
            };
            r.Role = role ?? AccountRole.Officer;

            // A supervisor with no rota written isn't on call; everyone else defaults to first caller.
            r.OnRota = !(IsNotOnCall(r.RotaText) || (role == AccountRole.Supervisor && r.RotaText is null));
            if (!r.OnRota)
            {
                if (role == AccountRole.Officer) Error(r, "rota", "Staff need a rota. Someone not on call is a Supervisor.");
                else if (role == AccountRole.Admin) Error(r, "rota", "An admin who isn't on call needs rotas to run: add them with Add person.");
            }
            else if (ParseRota(r.RotaText) is { } duty) r.Duty = duty;
            else Error(r, "rota", $"Rota must be First caller, Second caller, Specialist, DSA or Not on call, not {r.RotaText}.");
            if (r.OnRota && mine is { } m && !m.HasFlag(r.Duty)) Error(r, "rota", "You can only add people to the rotas you run.");
            if (r.Duty is Duty.Second or Duty.Specialist)
            {
                r.Department = ParseDepartment(r.DepartmentText);
                if (r.Department is null)
                    Error(r, "department", r.DepartmentText is null ? "Department is required for this rota: OMFS or PAEDS."
                        : $"Department must be OMFS or PAEDS, not {r.DepartmentText}.");
            }

            // Second callers, specialists and DSAs may be on the rota without a sign-in (the admin enters their leave).
            bool noLogin = r.Duty != Duty.Primary && r.Role == AccountRole.Officer;
            if (r.Email is not { } email) { if (!noLogin) Error(r, "email", "Email is required: it's how they sign in."); }
            else if (!AdminAccountEndpoints.IsValidEmail(email)) Error(r, "email", $"{email} is not a valid email address.");
            else if (emails.Contains(email)) Error(r, "email", $"{email} is already used by someone else.");
            else if (!seenEmails.TryAdd(email, r.Line)) Error(r, "email", $"Same email as row {seenEmails[email]}.");

            if (role is null) Error(r, "role", $"Role must be Staff, Admin or Supervisor, not {r.RoleText}.");
            else if (mine is not null && role != AccountRole.Officer)
                Error(r, "role", "Only a supervisor or master can add admins and supervisors.");

            if (r.Phone?.Length > 32) Error(r, "phone", "Phone number is too long (max 32 characters).");

            // A first caller works at a clinic; the others may leave the place blank.
            if ((r.OnRota && r.Duty == Duty.Primary) || r.State is not null || r.District is not null || r.Clinic is not null)
                CheckPlace(r, Error, states, districts, clinics);
        }

        return (rows, []);
    }

    /// <summary>State, district and clinic must exist and fit together; sets the row's clinic.</summary>
    private static void CheckPlace(Row r, Action<Row, string, string> error, List<string> states, List<District> districts,
        List<Clinic> clinics)
    {
        static bool Same(string? a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
        static string Names(IEnumerable<string> names) => names.Any() ? string.Join(", ", names) : "none yet";

        if (r.State is null) error(r, "state", "State is required.");
        if (r.District is null) error(r, "district", "District is required.");
        if (r.Clinic is null) error(r, "clinic", "Clinic is required.");
        if (r.State is null || r.District is null || r.Clinic is null) return;

        if (!states.Any(s => Same(s, r.State)))
        {
            error(r, "state", $"{r.State} is not set up as a state. Add it under Clinics & districts first, "
                + $"or fix the spelling. States set up: {Names(states)}.");
            return;
        }
        if (!districts.Any(d => Same(d.Name, r.District) && Same(d.State!.Name, r.State)))
        {
            var inState = districts.Where(d => Same(d.State!.Name, r.State)).Select(d => d.Name).Order();
            error(r, "district", $"{r.District} is not set up as a district of {r.State}. Add it under Clinics & districts first, "
                + $"or fix the spelling. Districts of {r.State}: {Names(inState)}.");
            return;
        }

        var clinic = clinics.FirstOrDefault(c => Same(c.Name, r.Clinic));
        if (clinic is null)
        {
            var inDistrict = clinics.Where(c => Same(c.District!.Name, r.District) && Same(c.District.State!.Name, r.State))
                .Select(c => c.Name).Order();
            error(r, "clinic", $"{r.Clinic} is not set up as a clinic. Add it under Clinics & districts first, "
                + $"or fix the spelling. Clinics in {r.District}: {Names(inDistrict)}.");
        }
        else if (!Same(clinic.District!.Name, r.District) || !Same(clinic.District.State!.Name, r.State))
            error(r, Same(clinic.District.State!.Name, r.State) ? "district" : "state",
                $"{clinic.Name} is in {clinic.District.Name}, {clinic.District.State!.Name}, not {r.District}, {r.State}.");
        else
        {
            r.ClinicId = clinic.Id;
            // Use the names as stored, so the preview shows the canonical spelling.
            (r.Clinic, r.District, r.State) = (clinic.Name, clinic.District.Name, clinic.District.State!.Name);
        }
    }
}
