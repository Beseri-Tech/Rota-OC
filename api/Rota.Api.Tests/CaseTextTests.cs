using System.Text.Json;
using Rota.Api.Data;
using Rota.Api.Services;

namespace Rota.Api.Tests;

/// <summary>The WhatsApp passover text; mobile/src/utils/case-text.ts is checked against the same fixture (mobile/src/utils/case-text.check.ts).</summary>
public class CaseTextTests
{
    private sealed record Sample(string Name, OnCallCase Case, string Expected);

    [Fact]
    public void WhatsApp_matches_the_shared_fixture()
    {
        var samples = JsonSerializer.Deserialize<List<Sample>>(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "case-text.json")),
            new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
        Assert.NotEmpty(samples);
        foreach (var s in samples) Assert.True(s.Expected == CaseText.WhatsApp(s.Case), s.Name);
    }
}
