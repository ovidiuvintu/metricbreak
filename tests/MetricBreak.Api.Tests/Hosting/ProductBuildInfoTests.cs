using System.Net.Http.Json;
using System.Reflection;
using MetricBreak.Api.Tests.Sessions;

namespace MetricBreak.Api.Tests.Hosting;

public sealed class ProductBuildInfoTests
{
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
