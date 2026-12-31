namespace MetricBreak.Api.Workspaces;

public sealed record WellIdentityResponse(string WellName, string? ApiUwi);
public sealed record UpdateWellIdentityRequest(string? ApiUwi);

internal static class WellIdentityValidator
{
    internal static string NormalizeName(string? name) => string.Join(" ",
        (name ?? string.Empty).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    internal static bool IsSafeFolderName(string name) =>
        !string.IsNullOrWhiteSpace(name) && name is not "." and not ".." &&
        !name.EndsWith('.') && name.IndexOfAny(Path.GetInvalidFileNameChars()) < 0 &&
        !name.Any(char.IsControl) && name.IndexOfAny(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) < 0 &&
        !System.Text.RegularExpressions.Regex.IsMatch(name, @"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    internal static bool TryNormalizeApi(string? value, out string? normalized)
    {
        normalized = null;
        if (string.IsNullOrWhiteSpace(value)) return true;
        var digits = new string(value.Where(c => c != '-' && !char.IsWhiteSpace(c)).ToArray());
        if (digits.Length is < 10 or > 14 || digits.Any(c => c < '0' || c > '9')) return false;
        normalized = digits;
        return true;
    }

    private static bool NameMatches(ProjectManifest manifest, string? name) =>
        !string.IsNullOrWhiteSpace(name) && string.Equals(NormalizeName(name), NormalizeName(manifest.ProjectName), StringComparison.OrdinalIgnoreCase);

    private static bool ApiMatches(ProjectManifest manifest, string? api) =>
        manifest.WellApiUwi is not null && TryNormalizeApi(api, out var normalized) && normalized == manifest.WellApiUwi;

    private static bool HasConflict(ProjectManifest manifest, TreatmentMetadataRecord metadata) =>
        new[] { metadata.WellName, metadata.DetectedWellName }.Any(name => !string.IsNullOrWhiteSpace(name) && !NameMatches(manifest, name)) ||
        (manifest.WellApiUwi is not null && new[] { metadata.ApiUwi, metadata.DetectedApiUwi }.Any(api => !string.IsNullOrWhiteSpace(api) && !ApiMatches(manifest, api)));

    internal static string GetStatus(ProjectManifest manifest, TreatmentMetadataRecord metadata)
    {
        if (HasConflict(manifest, metadata))
            return metadata.WellConflictConfirmed && !string.IsNullOrWhiteSpace(metadata.OverrideReason) ? "Overridden" : "Conflict";
        var name = NameMatches(manifest, metadata.DetectedWellName);
        var api = ApiMatches(manifest, metadata.DetectedApiUwi);
        return name && api ? "Verified" : name || api ? "PartiallyVerified" : "Unverified";
    }

    internal static bool TryValidate(ProjectManifest manifest, TreatmentMetadataRecord metadata, out ProjectStoreError? error)
    {
        error = null;
        if (manifest.WellApiUwi is not null && !TryNormalizeApi(metadata.ApiUwi, out _))
        {
            error = new ProjectStoreError("InvalidTreatmentApiUwi", "Treatment API/UWI must contain 10 to 14 digits.");
            return false;
        }
        if (HasConflict(manifest, metadata))
        {
            if (!metadata.WellConflictConfirmed)
            {
                error = new ProjectStoreError("WellIdentityConflict", "Treatment identity conflicts with the destination well. Explicitly confirm the conflict.");
                return false;
            }
            if (string.IsNullOrWhiteSpace(metadata.OverrideReason))
            {
                error = new ProjectStoreError("OverrideReasonRequired", "An identity conflict override requires a reason.");
                return false;
            }
        }
        return true;
    }
}
