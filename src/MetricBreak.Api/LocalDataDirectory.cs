namespace MetricBreak.Api;

/// <summary>
/// The folder that holds recordings, investigations, triage scans and workspace state.
/// </summary>
public static class LocalDataDirectory
{
    // Set by automated browser tests so they never read or change a person's real workspace.
    public const string OverrideVariable = "METRICBREAK_DATA_DIR";

    public static string Root()
    {
        var overridePath = Environment.GetEnvironmentVariable(OverrideVariable);
        return string.IsNullOrWhiteSpace(overridePath)
            ? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "MetricBreak")
            : Path.GetFullPath(overridePath);
    }
}
