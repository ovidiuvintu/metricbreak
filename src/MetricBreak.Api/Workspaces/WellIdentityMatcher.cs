using System.Text.Json;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Workspaces;

/// <summary>A local project is a possible well. It need not be open.</summary>
public sealed record WellMatchCandidate(
    Guid ProjectId, string WellName, string? ApiUwi, string RootPath,
    bool MatchesName, bool MatchesApi);

public sealed record WellMatchIssue(string Code, string Message);

/// <summary>Advisory match only; no project or recording is created or modified.</summary>
public sealed record WellMatchResult(
    string Status,
    string? DetectedWellName,
    string? NormalizedApiUwi,
    WellMatchCandidate? SuggestedWell,
    IReadOnlyList<WellMatchCandidate> Candidates,
    IReadOnlyList<WellMatchIssue> Issues);

internal sealed record WellIdentityCandidate(Guid ProjectId, string WellName, string? ApiUwi, string RootPath);

internal static class WellIdentityMatcher
{
    internal static WellMatchResult Match(
        IReadOnlyList<RecordingMetadataValue>? metadata,
        Func<IReadOnlyList<WellIdentityCandidate>> loadWells)
    {
        if (metadata is null)
            return new("Unavailable", null, null, null, [],
                [new("MetadataUnavailable", "CSV metadata has not been saved for this recording. Reimport the original recording to match it.")]);

        // Never use filename hints or user-entered treatment metadata as source identity.
        var names = Values(metadata, "wellName")
            .Select(WellIdentityValidator.NormalizeName)
            .Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        var rawApis = Values(metadata, "apiUwi").ToArray();
        var apis = new HashSet<string>(StringComparer.Ordinal);
        var issues = new List<WellMatchIssue>();
        if (names.Length > 1)
            issues.Add(new("ConflictingWellNames", "The CSV contains multiple distinct well names."));

        var invalidApi = false;
        foreach (var raw in rawApis)
        {
            if (!WellIdentityValidator.TryNormalizeApi(raw, out var api) || api is null)
                invalidApi = true;
            else
                apis.Add(api);
        }
        if (invalidApi)
            issues.Add(new("InvalidApiUwi", "The CSV contains an API/UWI that is not 10 to 14 digits, optionally separated by spaces or hyphens."));
        if (apis.Count > 1)
            issues.Add(new("ConflictingApiUwis", "The CSV contains multiple distinct API/UWI numbers."));

        var name = names.Length == 1 ? names[0] : null;
        var apiUwi = apis.Count == 1 && !invalidApi ? apis.Single() : null;
        WellMatchResult Result(string status, WellMatchCandidate? suggested = null,
            IReadOnlyList<WellMatchCandidate>? candidates = null) =>
            new(status, name, apiUwi, suggested, candidates ?? [], issues.ToArray());

        if (issues.Count > 0)
            return Result("ReviewRequired");
        if (name is null && apiUwi is null)
            return Result("Unassigned");

        WellMatchCandidate[] matches;
        try
        {
            matches = loadWells().Select(well =>
            {
                if (!WellIdentityValidator.TryNormalizeApi(well.ApiUwi, out var wellApi))
                    throw new InvalidDataException("A saved well has an invalid API/UWI.");
                return new WellMatchCandidate(well.ProjectId, well.WellName, wellApi, well.RootPath,
                    name is not null && string.Equals(name, WellIdentityValidator.NormalizeName(well.WellName), StringComparison.OrdinalIgnoreCase),
                    apiUwi is not null && string.Equals(apiUwi, wellApi, StringComparison.Ordinal));
            })
            .Where(candidate => candidate.MatchesApi || candidate.MatchesName)
            .OrderByDescending(candidate => candidate.MatchesApi)
            .ThenByDescending(candidate => candidate.MatchesName)
            .ThenBy(candidate => candidate.WellName, StringComparer.OrdinalIgnoreCase)
            .ThenBy(candidate => candidate.RootPath, StringComparer.Ordinal)
            .ThenBy(candidate => candidate.ProjectId)
            .ToArray();
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException
            or InvalidDataException or JsonException or ArgumentException)
        {
            // An incomplete search must not be reported as "no existing well".
            issues.Add(new("WellCatalogUnavailable", "The local well catalog could not be fully read. Review project storage before assigning or creating a well."));
            return Result("Unavailable");
        }

        var apiMatches = matches.Where(candidate => candidate.MatchesApi).ToArray();
        if (apiMatches.Length > 1)
        {
            issues.Add(new("MultipleApiMatches", "More than one local well has this API/UWI."));
            return Result("Ambiguous", candidates: matches);
        }
        if (apiMatches.Length == 1)
        {
            var candidate = apiMatches[0];
            if (name is not null && !candidate.MatchesName)
            {
                issues.Add(new("WellNameMismatch", "The API/UWI matches an existing well, but its well name differs. Review the name before assignment."));
                return Result("ReviewRequired", candidate, matches);
            }
            return Result("Matched", candidate, matches);
        }

        var nameMatches = matches.Where(candidate => candidate.MatchesName).ToArray();
        if (nameMatches.Length > 1)
        {
            issues.Add(new("MultipleNameMatches", "More than one local well has this name and no unique API/UWI match was found."));
            return Result("Ambiguous", candidates: matches);
        }
        if (nameMatches.Length == 1)
        {
            var candidate = nameMatches[0];
            if (apiUwi is null)
                return Result("Matched", candidate, matches);
            if (candidate.ApiUwi is null)
            {
                issues.Add(new("WellApiUwiMissing", "The matching well name has no configured API/UWI. Confirm its identity before associating this API/UWI."));
                return Result("ReviewRequired", candidate, matches);
            }
            issues.Add(new("ApiUwiMismatch", "The well name matches an existing well, but its API/UWI differs. Do not merge these identities without review."));
            return Result("ReviewRequired", candidates: matches);
        }

        return Result("NoMatch");
    }

    private static IEnumerable<string> Values(IReadOnlyList<RecordingMetadataValue> metadata, string field) =>
        metadata.Where(item => item is not null
            && string.Equals(item.Source, "csvHeader", StringComparison.OrdinalIgnoreCase)
            && string.Equals(item.Field, field, StringComparison.OrdinalIgnoreCase)
            && !string.IsNullOrWhiteSpace(item.Value))
        .Select(item => item.Value);
}
