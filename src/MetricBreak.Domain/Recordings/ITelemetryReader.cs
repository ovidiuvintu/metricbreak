namespace MetricBreak.Domain.Recordings;

public interface ITelemetryReader
{
    Guid RecordingId { get; }

    long SampleCount { get; }

    TelemetrySample Read(long sequenceNumber);
}

/// <summary>Indicates that concurrent calls to Read are safe and return stable samples during a scan.</summary>
public interface IConcurrentTelemetryReader : ITelemetryReader
{
}
