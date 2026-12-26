namespace MetricBreak.Api.Workspaces;

public sealed record WellIdentityResponse(string WellName, string? ApiUwi);
public sealed record UpdateWellIdentityRequest(string? ApiUwi);

internal static class WellIdentityValidator
{
    private static string NormalizeName(string? name) => string.Join(" ",
        (name ?? string.Empty).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    internal static bool TryNormalizeApi(string? value, out string? normalized)
    {
        normalized = null;
        if (string.IsNullOrWhiteSpace(value)) return true;
        var digits = new string(value.Where(c => c != '-' && !char.IsWhiteSpace(c)).ToArray());
        if (digits.Length is < 10 or > 14 || digits.Any(c => c < '0' || c > '9')) return false;
        normalized = digits;
        return true;
    }

    internal static bool TryValidate(ProjectManifest manifest, TreatmentMetadataRecord metadata, out ProjectStoreError? error)
    {
        error = null;
        var name = NormalizeName(metadata.WellName);
        var nameConflict = name.Length != 0 && !string.Equals(name, NormalizeName(manifest.ProjectName), StringComparison.OrdinalIgnoreCase);
        // Legacy identifiers remain accepted for projects without a configured API/UWI.
        var apiConflict = false;
        if (manifest.WellApiUwi is not null && !string.IsNullOrWhiteSpace(metadata.ApiUwi))
        {
            if (!TryNormalizeApi(metadata.ApiUwi, out var api))
            {
                error = new ProjectStoreError("InvalidTreatmentApiUwi", "Treatment API/UWI must contain 10 to 14 digits.");
                return false;
            }
            apiConflict = !string.Equals(api, manifest.WellApiUwi, StringComparison.Ordinal);
        }
        if ((nameConflict || apiConflict) && !metadata.WellConflictConfirmed)
        {
            error = new ProjectStoreError("WellIdentityConflict", "Treatment well name or API/UWI conflicts with the destination well. Correct the identity or explicitly confirm the conflict.");
            return false;
        }
        return true;
    }
}
