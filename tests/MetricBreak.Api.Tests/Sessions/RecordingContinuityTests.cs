using System.Globalization;
using MetricBreak.Api.Sessions;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class RecordingContinuityTests
{
    [Fact]
    public void SamplesExposeExactGapEvidenceWithoutAnomalyScanningAndPreserveNavigation()
    {
        var (imported, reader) = Import();
        var manager = new ReplaySessionManager();
        var session = manager.Create(imported);
        Assert.True(manager.TryGetSampleRange(session, 14, 2, out var response));
        var gap = Assert.Single(response!.Discontinuities);
        Assert.Equal("RecordingGap", gap.Classification);
        Assert.Equal((14L, 15L), (gap.PreviousSequence, gap.NextSequence));
        Assert.Equal("61000000000", gap.ObservedIntervalNanoseconds);
        Assert.Equal("1000000000", gap.ExpectedIntervalNanoseconds);
        Assert.Equal("60000000000", gap.EstimatedExcessIntervalNanoseconds);
        Assert.Equal(new long[] { 14, 15 }, response.Samples.Select(sample => sample.Sequence));
        Assert.Equal(reader.Read(14).Timestamp.UnixNanoseconds.ToString(CultureInfo.InvariantCulture), gap.PreviousTimestampNanoseconds);
        Assert.Equal(reader.Read(15).Timestamp.UnixNanoseconds.ToString(CultureInfo.InvariantCulture), gap.NextTimestampNanoseconds);
        Assert.True(manager.TryExecute(session, controller => { controller.Seek(14); return controller.StepForward(); }, out var forward));
        Assert.True(forward);
        Assert.True(manager.TryExecute(session, controller => controller.Position.SequenceNumber, out var after));
        Assert.Equal(15, after);
        Assert.True(manager.TryExecute(session, controller => controller.StepBackward(), out var backward));
        Assert.True(backward);
        Assert.True(manager.TryExecute(session, controller => controller.Position.SequenceNumber, out var before));
        Assert.Equal(14, before);
        Assert.Same(imported.Continuity, imported.Continuity);
    }

    [Fact]
    public void RepeatedAndEdgeRequestsReuseTheRecordingProfileAndExcludeUnrelatedBoundaries()
    {
        var (imported, reader) = Import();
        var manager = new ReplaySessionManager();
        var session = manager.Create(imported);
        Assert.True(manager.TryGetSampleRange(session, 14, 1, out var before));
        Assert.Single(before!.Discontinuities);
        var profiledReads = reader.Reads;
        Assert.True(manager.TryGetSampleRange(session, 15, 1, out var after));
        Assert.Single(after!.Discontinuities);
        Assert.Equal(profiledReads + 1, reader.Reads);
        Assert.True(manager.TryGetSampleRange(session, 16, 1, out var unrelated));
        Assert.Empty(unrelated!.Discontinuities);
        Assert.True(manager.TryGetSampleRange(session, 30, 1, out var empty));
        Assert.Empty(empty!.Discontinuities);
        Assert.Equal(profiledReads + 2, reader.Reads);
    }

    private static (ImportedCsvRecording Imported, CountingReader Reader) Import()
    {
        var start = DateTimeOffset.Parse("2026-11-22T09:59:45Z", CultureInfo.InvariantCulture);
        var csv = "Timestamp,Pressure\n" + string.Join("\n", Enumerable.Range(0, 30).Select(i =>
            $"{start.AddSeconds(i + (i >= 15 ? 60 : 0)).ToString("O", CultureInfo.InvariantCulture)},{i}"));
        using var text = new StringReader(csv);
        var parsed = new CsvTelemetryParser().Parse(text);
        var id = Guid.NewGuid();
        var reader = new CountingReader(new CsvTelemetryReader(id, parsed));
        return (new ImportedCsvRecording(new Recording(id, "Gap", new RecordingSource("gap.csv", "hash", csv.Length),
            DateTimeOffset.UtcNow), parsed.Channels, reader), reader);
    }

    private sealed class CountingReader(ITelemetryReader inner) : ITelemetryReader
    {
        public Guid RecordingId => inner.RecordingId;
        public long SampleCount => inner.SampleCount;
        public int Reads { get; private set; }
        public TelemetrySample Read(long sequenceNumber)
        {
            Reads++;
            return inner.Read(sequenceNumber);
        }
    }
}
