
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Ingestion.Csv;

public sealed class IndexedCsvTelemetryResult
{
    private readonly ChannelDefinition[] _channels;
    private readonly TelemetrySample[] _samples;

    public IReadOnlyList<ChannelDefinition> Channels { get; }

    public IReadOnlyList<TelemetrySample> Samples { get; }

    public TimestampOrigin TimestampOrigin { get; }

    public RecordingTimeline Timeline { get; }

    public TimestampMapping? TimestampMapping { get; }

    public IReadOnlyList<RecordingMetadataValue> Metadata { get; }
    public IReadOnlyList<string> ImportIssues { get; }
    public IReadOnlyList<CsvChannelMapping> ChannelMappings { get; }

    public IndexedCsvTelemetryResult(
        IEnumerable<ChannelDefinition> channels,
        IEnumerable<TelemetrySample> samples,
        TimestampOrigin timestampOrigin = TimestampOrigin.Unix,
        RecordingTimeline? timeline = null,
        TimestampMapping? timestampMapping = null,
        IReadOnlyList<string>? importIssues = null,
        IReadOnlyList<CsvChannelMapping>? channelMappings = null,
        IReadOnlyList<RecordingMetadataValue>? metadata = null)
    {
        ArgumentNullException.ThrowIfNull(channels);
        ArgumentNullException.ThrowIfNull(samples);
        if (!Enum.IsDefined(timestampOrigin))
            throw new ArgumentOutOfRangeException(nameof(timestampOrigin));

        _channels = channels.ToArray();
        _samples = samples.ToArray();

        Channels = Array.AsReadOnly(_channels);
        Samples = Array.AsReadOnly(_samples);
        TimestampOrigin = timestampOrigin;
        Timeline = timeline ?? RecordingTimeline.Empty;
        TimestampMapping = timestampMapping;
        ImportIssues = importIssues ?? Array.Empty<string>();
        Metadata = Array.AsReadOnly((metadata ?? []).ToArray());
        ChannelMappings = Array.AsReadOnly((channelMappings ?? []).ToArray());
    }
}

