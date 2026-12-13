using Rota.Api.Reports;
using Xunit;

namespace Rota.Api.Tests;

// The Docker image runs .NET in globalization-invariant mode, so the PDF writes Malay dates itself (no "ms-MY" culture).
public class EtapPdfDateTests
{
    [Fact]
    public void Writes_malay_dates_without_a_culture()
    {
        Assert.Equal("Jumaat, 25 Disember 2026", EtapPatientsPdf.Long(new DateOnly(2026, 12, 25)));
        Assert.Equal("Ahad, 3 Januari 2027", EtapPatientsPdf.Long(new DateOnly(2027, 1, 3)));
        Assert.Equal("Ogos", EtapPatientsPdf.Month(8));
    }
}
