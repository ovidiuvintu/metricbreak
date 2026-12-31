using MetricBreak.Api.Workspaces;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class WellIdentityMatcherTests
{
    private static readonly WellIdentityCandidate Smith =
        new(Guid.NewGuid(), "Smith 12H", "01-123-45678", "/smith");
    private static readonly WellIdentityCandidate Jones =
        new(Guid.NewGuid(), "Jones 4H", "9912345678", "/jones");

    [Theory]
    [InlineData(" smith   12h ", null)]
    [InlineData(null, "0112345678")]
    [InlineData("Smith 12H", "01-123-45678")]
    public void UniqueIdentity_MatchesByNameOrExactNormalizedApi(string? name, string? api)
    {
        var result = Resolve(name, api, Smith, Jones);
        Assert.Equal("Matched", result.Status);
        var suggested = result.SuggestedWell!;
        Assert.Equal(Smith.ProjectId, suggested.ProjectId);
        Assert.Equal(name is not null, suggested.MatchesName);
        Assert.Equal(api is not null, suggested.MatchesApi);
        Assert.Empty(result.Issues);
        Assert.Single(result.Candidates);
    }

    [Fact]
    public void ApiWinsWhenNamePointsToAnotherWell_ButRequiresReview()
    {
        var result = Resolve("Jones 4H", "0112345678", Jones, Smith);
        Assert.Equal("ReviewRequired", result.Status);
        Assert.Equal(Smith.ProjectId, result.SuggestedWell!.ProjectId);
        Assert.Equal("WellNameMismatch", Assert.Single(result.Issues).Code);
        Assert.Equal(new[] { Smith.ProjectId, Jones.ProjectId }, result.Candidates.Select(well => well.ProjectId).ToArray());
    }

    [Fact]
    public void IdenticalNamesWithDifferentApis_AreDisambiguatedByApi()
    {
        var sameName = Jones with { WellName = Smith.WellName };
        var result = Resolve(Smith.WellName, Smith.ApiUwi, sameName, Smith);
        Assert.Equal("Matched", result.Status);
        Assert.Equal(Smith.ProjectId, result.SuggestedWell!.ProjectId);
        Assert.Equal(2, result.Candidates.Count);
    }

    [Fact]
    public void MatchingNameAndDifferentApi_IsNotSuggested()
    {
        var result = Resolve(Smith.WellName, "0112345679", Smith);
        Assert.Equal("ReviewRequired", result.Status);
        Assert.Null(result.SuggestedWell);
        Assert.Equal("ApiUwiMismatch", Assert.Single(result.Issues).Code);
        Assert.Single(result.Candidates);
    }

    [Fact]
    public void MatchingNameWithoutConfiguredApi_RequiresReviewWhenCsvHasApi()
    {
        var result = Resolve(Smith.WellName, Smith.ApiUwi, Smith with { ApiUwi = null });
        Assert.Equal("ReviewRequired", result.Status);
        Assert.Equal(Smith.ProjectId, result.SuggestedWell!.ProjectId);
        Assert.Equal("WellApiUwiMissing", Assert.Single(result.Issues).Code);
    }

    [Fact]
    public void DuplicateApis_AreAmbiguousEvenWithMatchingName()
    {
        var result = Resolve(Smith.WellName, Smith.ApiUwi, Smith, Jones with { ApiUwi = Smith.ApiUwi });
        Assert.Equal("Ambiguous", result.Status);
        Assert.Null(result.SuggestedWell);
        Assert.Equal("MultipleApiMatches", Assert.Single(result.Issues).Code);
        Assert.Equal(2, result.Candidates.Count);
    }

    [Fact]
    public void DuplicateNames_AreAmbiguousWithoutAnExactApiMatch()
    {
        var result = Resolve(Smith.WellName, null, Smith, Jones with { WellName = " smith  12h " });
        Assert.Equal("Ambiguous", result.Status);
        Assert.Null(result.SuggestedWell);
        Assert.Equal("MultipleNameMatches", Assert.Single(result.Issues).Code);
    }

    [Theory]
    [InlineData("011234567800")]
    [InlineData("01123456780000")]
    [InlineData("1112345678")]
    public void ApiMatching_DoesNotTruncateOrConvertToNumbers(string api)
    {
        var result = Resolve(null, api, Smith);
        Assert.Equal("NoMatch", result.Status);
        Assert.Equal(api, result.NormalizedApiUwi);
        Assert.Null(result.SuggestedWell);
    }

    [Fact]
    public void EquivalentRepeatedCsvRows_AreNotConflicts()
    {
        RecordingMetadataValue[] metadata =
        [
            new("wellName", "smith  12h", "csvHeader"),
            new("wellName", "Smith 12H", "csvHeader"),
            new("apiUwi", "01-123-45678", "csvHeader"),
            new("apiUwi", "0112345678", "csvHeader"),
        ];
        var result = WellIdentityMatcher.Match(metadata, () => [Smith]);
        Assert.Equal("Matched", result.Status);
        Assert.Equal("0112345678", result.NormalizedApiUwi);
    }

    [Fact]
    public void ConflictingAndInvalidSourceIdentity_RequiresReviewWithoutSelectingAnyWell()
    {
        RecordingMetadataValue[] metadata =
        [
            new("wellName", "Smith 12H", "csvHeader"),
            new("wellName", "Jones 4H", "csvHeader"),
            new("apiUwi", "0112345678", "csvHeader"),
            new("apiUwi", "0112345679", "csvHeader"),
            new("apiUwi", "invalid", "csvHeader"),
        ];
        var result = WellIdentityMatcher.Match(metadata, () => throw new InvalidOperationException("Must not search"));
        Assert.Equal("ReviewRequired", result.Status);
        Assert.Null(result.SuggestedWell);
        Assert.Null(result.DetectedWellName);
        Assert.Null(result.NormalizedApiUwi);
        Assert.Equal(new[] { "ConflictingWellNames", "InvalidApiUwi", "ConflictingApiUwis" },
            result.Issues.Select(issue => issue.Code).ToArray());
    }

    [Fact]
    public void MissingCsvIdentity_IgnoresFilenameHintsAndDoesNotReadProjects()
    {
        RecordingMetadataValue[] metadata =
        [
            new("wellName", "Smith 12H", "filename"),
            new("apiUwi", "0112345678", "filename"),
            new("wellName", " ", "csvHeader"),
            new("operator", "Example", "csvHeader"),
        ];
        var result = WellIdentityMatcher.Match(metadata, () => throw new InvalidOperationException("Must not search"));
        Assert.Equal("Unassigned", result.Status);
        Assert.Null(result.SuggestedWell);
        Assert.Empty(result.Candidates);
        Assert.Empty(result.Issues);
    }

    [Fact]
    public void LegacyMetadataAndUnreadableCatalog_AreNotReportedAsNoMatch()
    {
        var legacy = WellIdentityMatcher.Match(null, () => [Smith]);
        Assert.Equal("Unavailable", legacy.Status);
        Assert.Equal("MetadataUnavailable", Assert.Single(legacy.Issues).Code);

        var unavailable = WellIdentityMatcher.Match([new("wellName", "Smith 12H", "csvHeader")],
            () => throw new IOException("Failed to read manifest."));
        Assert.Equal("Unavailable", unavailable.Status);
        Assert.Equal("WellCatalogUnavailable", Assert.Single(unavailable.Issues).Code);
    }

    private static WellMatchResult Resolve(string? name, string? api, params WellIdentityCandidate[] wells)
    {
        var metadata = new List<RecordingMetadataValue>();
        if (name is not null) metadata.Add(new("wellName", name, "csvHeader"));
        if (api is not null) metadata.Add(new("apiUwi", api, "csvHeader"));
        return WellIdentityMatcher.Match(metadata, () => wells);
    }
}
