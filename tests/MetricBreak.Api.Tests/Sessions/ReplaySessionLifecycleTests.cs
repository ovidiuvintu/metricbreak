using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using MetricBreak.Api.Sessions;
using MetricBreak.Ingestion.Csv;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class ReplaySessionLifecycleTests
{
    private const string Csv = "Timestamp,Pressure,Rate\n2026-11-08T10:00:00Z,8500,40\n2026-11-08T10:00:01Z,8700,42\n";
    private sealed class Clock : TimeProvider
    {
        private DateTimeOffset _now = new(2026, 12, 18, 0, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => _now;
        public void Advance(TimeSpan interval) => _now += interval;
    }

    [Fact]
    public async Task FiftyReplacements_KeepOneOwnedSession_AndClosedSessionsAreUnavailable()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        Guid? current = null;
        for (var i = 0; i < 50; i++)
        {
            var next = await Import(client);
            // A candidate must be available before releasing the old owner.
            using var ready = await client.GetAsync($"/api/sessions/{next}");
            Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
            if (current is Guid previous)
            {
                using var closed = await client.DeleteAsync($"/api/sessions/{previous}");
                Assert.Equal(HttpStatusCode.NoContent, closed.StatusCode);
                using var stale = await client.GetAsync($"/api/sessions/{previous}");
                Assert.Equal(HttpStatusCode.NotFound, stale.StatusCode);
                using var repeated = await client.DeleteAsync($"/api/sessions/{previous}");
                Assert.Equal(HttpStatusCode.NotFound, repeated.StatusCode);
            }
            current = next;
            Assert.Equal(1, factory.SessionManager.ActiveSessionCount);
        }
        using var finalClose = await client.DeleteAsync($"/api/sessions/{current}");
        Assert.Equal(HttpStatusCode.NoContent, finalClose.StatusCode);
        Assert.Equal(0, factory.SessionManager.ActiveSessionCount);
        Assert.Equal(50L, factory.SessionManager.CreatedSessionCount);
        Assert.Equal(50L, factory.SessionManager.RemovedSessionCount);
    }

    [Fact]
    public async Task Reaper_ExpiresOnlyOptedInAbandonedSessions_AndRespectsLeaseRenewal()
    {
        var clock = new Clock();
        var manager = new ReplaySessionManager(clock);
        using var factory = new MetricBreakApiFactory();
        using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<ReplaySessionManager>();
            services.AddSingleton(manager);
        }));
        using var client = host.CreateClient();
        var legacy = await Import(client);
        var abandoned = await Import(client, browser: true);
        var active = await Import(client, browser: true);
        var retention = TimeSpan.FromDays(7);
        clock.Advance(TimeSpan.FromDays(6));
        using var lease = await client.PostAsync($"/api/sessions/{active}/lease", null);
        Assert.Equal(HttpStatusCode.NoContent, lease.StatusCode);
        clock.Advance(TimeSpan.FromDays(2));

        Assert.Equal(1, manager.ReapAbandonedBrowserSessions(retention));
        Assert.False(manager.TryGetSnapshot(abandoned, out _));
        Assert.True(manager.TryGetSnapshot(active, out _));
        Assert.True(manager.TryGetSnapshot(legacy, out _));
        Assert.Equal(1L, manager.AbandonedSessionCount);
        using var staleLease = await client.PostAsync($"/api/sessions/{abandoned}/lease", null);
        Assert.Equal(HttpStatusCode.NotFound, staleLease.StatusCode);
    }

    [Fact]
    public void Reaper_DoesNotRemoveAnInFlightRequest_AndExplicitCloseDoesNotDisposeItsReader()
    {
        var clock = new Clock();
        var manager = new ReplaySessionManager(clock);
        var path = Path.GetTempFileName();
        try
        {
            File.WriteAllText(path, Csv);
            var imported = new CsvRecordingImporter().Import(path);
            var id = manager.Create(imported);
            Assert.True(manager.RenewBrowserLease(id));
            using var operation = manager.BeginSessionRequest(id);
            Assert.NotNull(operation);
            Assert.True(manager.TryGetAnomalyScanInput(id, out var reader, out _));
            clock.Advance(TimeSpan.FromDays(8));
            Assert.Equal(0, manager.ReapAbandonedBrowserSessions(TimeSpan.FromDays(7)));
            Assert.True(manager.Remove(id));
            Assert.False(manager.TryGetSnapshot(id, out _));
            // A captured immutable reader is safe until the request completes.
            Assert.Equal(0L, reader!.Read(0).SequenceNumber);
            operation.Dispose();
            Assert.Equal(0, manager.ActiveSessionCount);
        }
        finally { File.Delete(path); }
    }

    private static async Task<Guid> Import(HttpClient client, bool browser = false)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(Csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        form.Add(file, "file", "lifecycle.csv");
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/sessions") { Content = form };
        if (browser) request.Headers.Add("X-MetricBreak-Browser-Session", "1");
        using var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("sessionId").GetGuid();
    }
}
