using System.Globalization;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Api.Sessions;

public sealed record RecordingDiscontinuityResponse(
    string Classification,
    long PreviousSequence,
    long NextSequence,
    string PreviousTimestampNanoseconds,
    string NextTimestampNanoseconds,
    string ObservedIntervalNanoseconds,
    string? ExpectedIntervalNanoseconds,
    string? EstimatedExcessIntervalNanoseconds)
{
    public static RecordingDiscontinuityResponse From(RecordingDiscontinuity boundary) => new(
        boundary.Classification, boundary.PreviousSequence, boundary.NextSequence,
        boundary.PreviousTimestamp.UnixNanoseconds.ToString(CultureInfo.InvariantCulture),
        boundary.NextTimestamp.UnixNanoseconds.ToString(CultureInfo.InvariantCulture),
        boundary.ObservedIntervalNanoseconds.ToString(CultureInfo.InvariantCulture),
        boundary.ExpectedIntervalNanoseconds?.ToString(CultureInfo.InvariantCulture),
        boundary.EstimatedExcessIntervalNanoseconds?.ToString(CultureInfo.InvariantCulture));
}
