using System.Net;
using MetricBreak.Api.Tests.Sessions;

namespace MetricBreak.Api.Tests.Hosting;

public sealed class LocalApiOriginProtectionTests
{
    [Fact]
    public async Task ApiRejectsRequestsFromAnotherHostOrigin()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/about");
        request.Headers.TryAddWithoutValidation("Origin", "http://attacker.example");

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task ApiAllowsSameHostOriginThroughDevelopmentProxy()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/about");
        request.Headers.TryAddWithoutValidation("Origin", "http://localhost:5173");

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task ApiRejectsUnlistedHostHeader()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/about");
        request.Headers.Host = "attacker.example";

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
