using System.Reflection;

namespace MetricBreak.Api;

public sealed record ProductBuildInfo(string Version, string BuildIdentifier)
{
    public static ProductBuildInfo Current { get; } = ReadAssembly();

    private static ProductBuildInfo ReadAssembly()
    {
        var informationalVersion = typeof(ProductBuildInfo).Assembly
            .GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
            ?? throw new InvalidOperationException("The product build metadata is missing.");
        var separator = informationalVersion.IndexOf('+', StringComparison.Ordinal);
        if (separator <= 0 || separator == informationalVersion.Length - 1)
            throw new InvalidOperationException("The product build metadata must contain a version and build identifier.");

        return new ProductBuildInfo(informationalVersion[..separator], informationalVersion[(separator + 1)..]);
    }
}

// Additive startup identity; the existing about version/build fields are unchanged.
public sealed record ProductStartupInfo(
    string Version,
    string BuildIdentifier,
    string ProductName,
    int StartupProtocol,
    string WorkspaceIdentity,
    bool BundledUi,
    int ProcessId);
