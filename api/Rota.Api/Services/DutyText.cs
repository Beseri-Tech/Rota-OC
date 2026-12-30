using Rota.Api.Data;

namespace Rota.Api.Services;

public static class DutyText
{
    public static string Name(Duty duty) => duty switch
    {
        Duty.Primary => "first caller",
        Duty.Second => "second caller",
        Duty.Specialist => "specialist",
        Duty.Dsa => "DSA",
        _ => duty.ToString(),
    };
}
