using System.Net.Http.Json;
using System.Reflection;
using MetricBreak.Api.Tests.Sessions;

namespace MetricBreak.Api.Tests.Hosting;

public sealed class ProductBuildInfoTests
{
    [Fact]
    public async Task About_IdentifiesTheOwnedWorkspaceAndProcess()
    {
        using var first = new MetricBreakApiFactory();
        using var second = new MetricBreakApiFactory();
        using var firstClient = first.CreateClient();
        using var secondClient = second.CreateClient();
        var a = await firstClient.GetFromJsonAsync<ProductStartupInfo>("/api/about");
        var b = await secondClient.GetFromJsonAsync<ProductStartupInfo>("/api/about");
        Assert.NotNull(a);
        Assert.NotNull(b);
        Assert.Equal("MetricBreak", a.ProductName);
        Assert.Equal(1, a.StartupProtocol);
        Assert.Equal(Environment.ProcessId, a.ProcessId);
        Assert.Matches("^[0-9A-F]{64}$", a.WorkspaceIdentity);
        Assert.NotEqual(a.WorkspaceIdentity, b.WorkspaceIdentity);
    }

    [Fact]
    public async Task About_ReturnsTheStampedProductVersionAndBuildIdentifier()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var about = await client.GetFromJsonAsync<ProductBuildInfo>("/api/about");
        Assert.NotNull(about);
        Assert.Matches(@"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$", about.Version);
        Assert.Matches(@"^[0-9A-Za-z.-]+$", about.BuildIdentifier);
        var stamped = typeof(ProductBuildInfo).Assembly
            .GetCustomAttribute<AssemblyInformationalVersionAttribute>()!.InformationalVersion;
        Assert.Equal($"{about.Version}+{about.BuildIdentifier}", stamped);
    }
}
