using MetricBreak.Api.Sessions;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class ChannelOverviewTests
{
    [Fact]
    public void Build_IncludesExtremaAndMissingValuesAcrossPages()
    {
        var rows = Enumerable.Range(0, 6001).Select(index =>
            $"{DateTimeOffset.UnixEpoch.AddSeconds(index):O},{(index == 5999 ? "" : index == 6000 ? "999" : "1")}");
        var csv = "Timestamp,Pressure\n" + string.Join("\n", rows);
        var parsed = new CsvTelemetryParser().Parse(new StringReader(csv));
        var recordingId = Guid.NewGuid();
        var recording = new Recording(recordingId, "Overview", new RecordingSource("test.csv", "hash", csv.Length), DateTimeOffset.UtcNow);
        var manager = new ReplaySessionManager();
        var sessionId = manager.Create(new ImportedCsvRecording(recording, parsed.Channels, new CsvTelemetryReader(recordingId, parsed)));
        Assert.True(manager.TryGetChannels(sessionId, out var channels));

        var result = ChannelOverview.Build(manager, sessionId, channels!);

        Assert.NotNull(result);
        Assert.Equal(6001, result.TotalSamples);
        var channel = Assert.Single(result.Channels);
        Assert.Equal(100, channel.Buckets.Count);
        Assert.Equal(999, channel.Buckets[^1].Maximum);
        Assert.True(channel.Buckets[^1].HasMissing);
        Assert.Equal(1, channel.Buckets[0].Minimum);
    }

    [Fact]
    public void Build_IncludesBoundaryAtPageEdgeOnce()
    {
        var rows = Enumerable.Range(0, 5010).Select(index =>
            $"{DateTimeOffset.UnixEpoch.AddSeconds(index + (index >= 5000 ? 10 : 0)):O},70,{index}");
        var csv = "Timestamp,Rate,Pressure\n" + string.Join("\n", rows);
        var parsed = new CsvTelemetryParser().Parse(new StringReader(csv));
        var recordingId = Guid.NewGuid();
        var recording = new Recording(recordingId, "Overview", new RecordingSource("test.csv", "hash", csv.Length), DateTimeOffset.UtcNow);
        var manager = new ReplaySessionManager();
        var sessionId = manager.Create(new ImportedCsvRecording(recording, parsed.Channels, new CsvTelemetryReader(recordingId, parsed)));
        Assert.True(manager.TryGetChannels(sessionId, out var channels));

        var result = ChannelOverview.Build(manager, sessionId, [channels![1]], includeSamples: true)!;

        Assert.Equal(channels, result.ChannelColorRoster);
        Assert.Equal("Pressure", Assert.Single(result.Channels).Name);

        var boundary = Assert.Single(result.Discontinuities);
        Assert.Equal(4999, boundary.PreviousSequence);
        Assert.Equal(5000, boundary.NextSequence);
        Assert.Equal("RecordingGap", boundary.Classification);
        Assert.Equal(5000, Assert.Single(result.Channels).Values![5000]);
    }

    [Fact]
    public void Build_UnknownSession_ReturnsNull()
    {
        Assert.Null(ChannelOverview.Build(new ReplaySessionManager(), Guid.NewGuid(), Array.Empty<ChannelMetadataResponse>()));
    }
}
