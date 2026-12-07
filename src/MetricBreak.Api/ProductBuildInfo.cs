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
