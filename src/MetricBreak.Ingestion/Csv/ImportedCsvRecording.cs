
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Calculations;

namespace MetricBreak.Ingestion.Csv;

public sealed class ImportedCsvRecording
{
    public Recording Recording { get; }

    public IReadOnlyList<ChannelDefinition> Channels { get; }

    public ITelemetryReader Reader { get; }

    private readonly Lazy<RecordingContinuity> _continuity;
    public RecordingContinuity Continuity => _continuity.Value;

    public TimestampOrigin TimestampOrigin { get; }

    public RecordingTimeline Timeline { get; }

    public TimestampMapping? TimestampMapping { get; }

    public ImportedCsvRecording(
        Recording recording,
        IReadOnlyList<ChannelDefinition> channels,
        ITelemetryReader reader,
        TimestampOrigin timestampOrigin = TimestampOrigin.Unix,
        RecordingTimeline? timeline = null,
        TimestampMapping? timestampMapping = null,
        IReadOnlyList<string>? importIssues = null,
        IReadOnlyList<CsvChannelMapping>? channelMappings = null,
        IReadOnlyList<RecordingMetadataValue>? metadata = null)
    {
        ArgumentNullException.ThrowIfNull(recording);
        ArgumentNullException.ThrowIfNull(channels);
        ArgumentNullException.ThrowIfNull(reader);
        if (!Enum.IsDefined(timestampOrigin))
            throw new ArgumentOutOfRangeException(nameof(timestampOrigin));

        if (reader.RecordingId != recording.Id)
        {
            throw new ArgumentException(
                "Reader must belong to the supplied recording.",
                nameof(reader));
        }

        Recording = recording;
        Channels = Array.AsReadOnly(channels.ToArray());
        Reader = reader;
        _continuity = new Lazy<RecordingContinuity>(() => RecordingContinuity.Analyze(reader));
        TimestampOrigin = timestampOrigin;
        Timeline = timeline ?? RecordingTimeline.Empty;
        TimestampMapping = timestampMapping;
        ImportIssues = importIssues ?? Array.Empty<string>();
        Metadata = Array.AsReadOnly((metadata ?? []).ToArray());
        ChannelMappings = Array.AsReadOnly((channelMappings ?? []).ToArray());
    }

    public IReadOnlyList<RecordingMetadataValue> Metadata { get; }
    public IReadOnlyList<string> ImportIssues { get; }
    public IReadOnlyList<CsvChannelMapping> ChannelMappings { get; }
    public IReadOnlyList<ChannelDefinition> RecordedChannels => CalculatedChannels.Count == 0 ? Channels :
        Channels.Where(channel => !CalculatedChannels.Any(d => d.Name == channel.Name)).ToArray();
    public IReadOnlyList<CalculatedChannel> CalculatedChannels { get; private init; } = [];

    public ImportedCsvRecording WithCalculatedChannels(IReadOnlyList<CalculatedChannel>? definitions,
        CancellationToken cancellationToken = default)
    {
        if (definitions is null || definitions.Count == 0) return this;
        if (CalculatedChannels.Count > 0)
            throw new ArgumentException("Calculated channels must be applied to the original recording.");
        var result = CalculatedChannelEngine.Apply(Reader, Channels, definitions,
            Timeline.Stages.Select(stage => stage.SampleSequence).ToArray(), cancellationToken);
        return new ImportedCsvRecording(Recording, result.Channels, result.Reader, TimestampOrigin,
            Timeline, TimestampMapping, ImportIssues, ChannelMappings, Metadata) { CalculatedChannels = result.Definitions };
    }
}

