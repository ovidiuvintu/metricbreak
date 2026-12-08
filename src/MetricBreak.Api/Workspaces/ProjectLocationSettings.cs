using System.Text.Json;
using MetricBreak.Api.Persistence;

namespace MetricBreak.Api.Workspaces;

public sealed class ProjectLocationSettings
{
    private readonly string _settingsPath;
    private readonly string _defaultFolder;
    private readonly object _gate = new();

    public ProjectLocationSettings() : this(
        Path.Combine(LocalDataDirectory.Root(), "project-location.json"), DefaultFolder())
    {
    }

    public ProjectLocationSettings(string settingsPath, string defaultFolder)
    {
        _settingsPath = Path.GetFullPath(settingsPath);
        _defaultFolder = Path.GetFullPath(defaultFolder);
    }

    public ProjectLocation Get()
    {
        lock (_gate)
        {
            if (!File.Exists(_settingsPath)) return new(_defaultFolder, _defaultFolder);
            var settings = JsonSerializer.Deserialize<ProjectLocation>(File.ReadAllText(_settingsPath));
            if (settings is null || string.IsNullOrWhiteSpace(settings.Folder) || !Path.IsPathFullyQualified(settings.Folder))
                throw new InvalidDataException("The saved project folder setting is invalid.");
            return new(settings.Folder, _defaultFolder);
        }
    }

    public ProjectLocation Save(string? folder)
    {
        var value = string.IsNullOrWhiteSpace(folder) ? _defaultFolder : folder.Trim();
        if (!Path.IsPathFullyQualified(value)) throw new ArgumentException("Enter an absolute folder path on the machine running MetricBreak.");
        value = Path.GetFullPath(value);
        lock (_gate)
        {
            var result = new ProjectLocation(value, _defaultFolder);
            AtomicJsonFile.Write(_settingsPath, JsonSerializer.Serialize(result));
            return result;
        }
    }

    private static string DefaultFolder()
    {
        var configured = Environment.GetEnvironmentVariable("METRICBREAK_WORKSPACE_DIR");
        if (!string.IsNullOrWhiteSpace(configured))
        {
            if (!Path.IsPathFullyQualified(configured)) throw new InvalidOperationException("METRICBREAK_WORKSPACE_DIR must be an absolute path.");
            return configured;
        }
        if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(LocalDataDirectory.OverrideVariable)))
            return Path.Combine(LocalDataDirectory.Root(), "workspace");
        return OperatingSystem.IsWindows() ? @"C:\metricbreak\workspace" : Path.Combine(LocalDataDirectory.Root(), "workspace");
    }
}

public sealed record ProjectLocation(string Folder, string DefaultFolder);
public sealed record UpdateProjectLocationRequest(string? Folder);
