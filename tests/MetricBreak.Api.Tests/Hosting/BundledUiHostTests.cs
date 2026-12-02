using System.Net;
using Microsoft.AspNetCore.Hosting;

namespace MetricBreak.Api.Tests.Hosting;

public sealed class BundledUiHostTests
{
    [Fact]
    public async Task Root_ReturnsBundledIndex()
    {
        using var factory = new BundledUiFactory();
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);

        var html = await response.Content.ReadAsStringAsync();
        Assert.Contains("MetricBreak Local", html, StringComparison.Ordinal);
        Assert.DoesNotContain("fonts.googleapis.com", html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task StaticAsset_IsServedFromWebRoot()
    {
        using var factory = new BundledUiFactory();
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/assets/app.js");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var script = await response.Content.ReadAsStringAsync();
        Assert.Contains("local", script, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ClientRoute_ReturnsBundledIndex()
    {
        using var factory = new BundledUiFactory();
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/workspace");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync();
        Assert.Contains("MetricBreak Local", html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UnknownApiRoute_DoesNotReturnTheUi()
    {
        using var factory = new BundledUiFactory();
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/api/not-a-route");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("MetricBreak Local", body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task MissingAsset_DoesNotReturnTheUi()
    {
        using var factory = new BundledUiFactory();
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/assets/missing.js");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("MetricBreak Local", body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task OpenProjects_RemainsJsonWhenUiIsBundled()
    {
        using var factory = new BundledUiFactory();
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/api/projects/open");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(
            "application/json",
            response.Content.Headers.ContentType?.MediaType);
    }
}

file sealed class BundledUiFactory : MetricBreak.Api.Tests.Sessions.MetricBreakApiFactory
{
    private readonly string _webRoot;

    public BundledUiFactory()
    {
        _webRoot = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-ui",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(Path.Combine(_webRoot, "assets"));
        File.WriteAllText(
            Path.Combine(_webRoot, "index.html"),
            "<!doctype html><html><head><title>MetricBreak Local</title></head><body><div id=\"root\"></div></body></html>");
        File.WriteAllText(
            Path.Combine(_webRoot, "assets", "app.js"),
            "console.log('local');");
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseWebRoot(_webRoot);
        base.ConfigureWebHost(builder);
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);

        if (!disposing || !Directory.Exists(_webRoot))
        {
            return;
        }

        try
        {
            Directory.Delete(_webRoot, recursive: true);
        }
        catch (IOException)
        {
            // The host releases file watchers asynchronously.
        }
    }
}
