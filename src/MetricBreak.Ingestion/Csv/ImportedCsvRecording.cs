
using MetricBreak.Domain.Recordings;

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
        IReadOnlyList<string>? importIssues = null)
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
    }

    public IReadOnlyList<string> ImportIssues { get; }
}

