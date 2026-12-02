using System.Net;
using Microsoft.AspNetCore.Hosting;

namespace MetricBreak.Api.Tests.Hosting;

public sealed class ScalarEndpointTests
{
    [Fact]
    public async Task OpenApiDocument_IsServed()
    {
        using var factory = new MetricBreak.Api.Tests.Sessions.MetricBreakApiFactory();
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/openapi/v1.json");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var json = await response.Content.ReadAsStringAsync();
        Assert.Contains("\"openapi\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ScalarReference_IsServed()
    {
        using var factory = new MetricBreak.Api.Tests.Sessions.MetricBreakApiFactory();
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/scalar/v1");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync();
        Assert.Contains("Scalar API Reference", html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ScalarReference_IsServedOutsideDevelopment()
    {
        using var factory = new ProductionApiFactory();
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/scalar/v1");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}

file sealed class ProductionApiFactory
    : MetricBreak.Api.Tests.Sessions.MetricBreakApiFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseEnvironment("Production");
    }
}
