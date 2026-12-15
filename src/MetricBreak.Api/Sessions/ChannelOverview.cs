namespace MetricBreak.Api.Sessions;

public sealed record ChannelOverviewBucket(double? Minimum, double? Maximum, bool HasMissing);

public sealed record ChannelOverviewItem(
    Guid ChannelId,
    string Name,
    string? Unit,
    string ValueType,
    IReadOnlyList<ChannelOverviewBucket> Buckets,
    IReadOnlyList<double?>? Values = null);

public sealed record ChannelOverviewResponse(long TotalSamples, IReadOnlyList<ChannelOverviewItem> Channels)
{
    public IReadOnlyList<ChannelMetadataResponse>? ChannelColorRoster { get; init; }
    public IReadOnlyList<RecordingDiscontinuityResponse> Discontinuities { get; init; } = [];
}

public static class ChannelOverview
{
    private const int BucketCount = 100;
    private const int PageSize = 5000;

    public static ChannelOverviewResponse? Build(
        ReplaySessionManager sessions,
        Guid sessionId,
        IReadOnlyList<ChannelMetadataResponse> channels,
        bool includeSamples = false)
    {
        if (!sessions.TryGetSampleRange(sessionId, 0, 1, out var first) || first is null)
            return null;

        var total = first.TotalSamples;
        if (channels.Count == 0)
            return new ChannelOverviewResponse(total, Array.Empty<ChannelOverviewItem>());
        var count = (int)Math.Min(total, BucketCount);
        var buckets = channels.Select(_ => new ChannelOverviewBucket[count]).ToArray();
        var values = includeSamples ? channels.Select(_ => new List<double?>()).ToArray() : null;
        var discontinuities = new List<RecordingDiscontinuityResponse>();
        for (var channel = 0; channel < channels.Count; channel++)
            for (var bucket = 0; bucket < count; bucket++)
                buckets[channel][bucket] = new ChannelOverviewBucket(null, null, false);

        for (long start = 0; start < total; start += PageSize)
        {
            if (!sessions.TryGetSampleRange(sessionId, start, PageSize, out var page) || page is null)
                return null;

            if (includeSamples)
                discontinuities.AddRange(page.Discontinuities.Where(gap => gap.NextSequence >= start && gap.NextSequence < start + page.Count));

            for (var offset = 0; offset < page.Samples.Count; offset++)
            {
                var bucket = (int)((start + offset) * count / total);
                for (var channel = 0; channel < channels.Count; channel++)
                {
                    var previous = buckets[channel][bucket];
                    page.Samples[offset].Channels.TryGetValue(channels[channel].ChannelId, out var value);
                    if (value is not null && !double.IsFinite(value.Value)) value = null;
                    values?[channel].Add(value);
                    if (value is null)
                    {
                        buckets[channel][bucket] = previous with { HasMissing = true };
                    }
                    else
                    {
                        buckets[channel][bucket] = previous with
                        {
                            Minimum = previous.Minimum is double minimum ? Math.Min(minimum, value.Value) : value,
                            Maximum = previous.Maximum is double maximum ? Math.Max(maximum, value.Value) : value,
                        };
                    }
                }
            }
        }

        IReadOnlyList<ChannelMetadataResponse>? channelColorRoster = null;
        if (includeSamples && !sessions.TryGetChannels(sessionId, out channelColorRoster))
            return null;

        return new ChannelOverviewResponse(total, channels.Select((channel, index) =>
            new ChannelOverviewItem(channel.ChannelId, channel.Name, channel.Unit, channel.ValueType, buckets[index], values?[index])).ToArray())
        {
            ChannelColorRoster = channelColorRoster,
            Discontinuities = discontinuities,
        };
    }
}
