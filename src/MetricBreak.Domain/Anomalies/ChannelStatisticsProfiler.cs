using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

public static class ChannelStatisticsProfiler
{
    public static ChannelStatistics Profile(ITelemetryReader reader, ChannelDefinition channel,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        ArgumentNullException.ThrowIfNull(channel);
        if (channel.ValueType != ChannelValueType.Numeric)
            throw new ArgumentException("A numeric channel is required.", nameof(channel));
        cancellationToken.ThrowIfCancellationRequested();

        var sampleCount = reader.SampleCount;
        var reservoir = new DeterministicSample<double>();
        long valid = 0, zeros = 0, changes = 0;
        double minimum = 0, maximum = 0, mean = 0;
        double? previous = null;
        for (long sequence = 0; sequence < sampleCount; sequence++)
        {
            if ((sequence & 1023) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var value = reader.Read(sequence).GetValue(channel.Id);
            if (value is not double number || !double.IsFinite(number))
            {
                previous = null;
                continue;
            }

            valid++;
            if (valid == 1)
            {
                minimum = maximum = mean = number;
            }
            else
            {
                minimum = Math.Min(minimum, number);
                maximum = Math.Max(maximum, number);
                var delta = number - mean;
                mean = double.IsFinite(delta)
                    ? mean + delta / valid
                    : mean * ((valid - 1d) / valid) + number / valid;
            }
            if (number == 0)
                zeros++;
            if (previous is double preceding && preceding != number)
                changes++;
            previous = number;
            reservoir.Add(number);
        }

        cancellationToken.ThrowIfCancellationRequested();
        if (valid == 0)
            return new ChannelStatistics(channel.Id, channel.Name, sampleCount, 0, sampleCount,
                null, null, null, null, null, null, 0, 0, false, false);

        // Scale squared deviations to avoid overflow in the variance accumulator.
        var halveDifferences = !double.IsFinite(maximum - mean) || !double.IsFinite(minimum - mean);
        double scale = 0, sumSquares = 0;
        for (long sequence = 0; sequence < sampleCount; sequence++)
        {
            if ((sequence & 1023) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var value = reader.Read(sequence).GetValue(channel.Id);
            if (value is not double number || !double.IsFinite(number))
                continue;
            var difference = Math.Abs(halveDifferences ? number / 2 - mean / 2 : number - mean);
            if (difference > scale)
            {
                var ratio = scale / difference;
                sumSquares = 1 + sumSquares * ratio * ratio;
                scale = difference;
            }
            else if (scale != 0)
            {
                var ratio = difference / scale;
                sumSquares += ratio * ratio;
            }
        }
        var deviation = scale * Math.Sqrt(sumSquares / valid);
        if (halveDifferences)
            deviation *= 2;

        reservoir.Sort();
        var median = Median(reservoir.Values, reservoir.Length);
        for (var index = 0; index < reservoir.Length; index++)
            reservoir.Values[index] = Math.Abs(reservoir.Values[index] - median);
        reservoir.Sort();
        var mad = Median(reservoir.Values, reservoir.Length);
        cancellationToken.ThrowIfCancellationRequested();
        return new ChannelStatistics(channel.Id, channel.Name, sampleCount, valid, sampleCount - valid,
            minimum, maximum, mean, deviation, median, mad, zeros, changes, minimum == maximum,
            valid > DeterministicSample<double>.Capacity);
    }

    private static double Median(double[] sorted, int count)
    {
        var middle = count / 2;
        if ((count & 1) != 0)
            return sorted[middle];
        var left = sorted[middle - 1];
        var right = sorted[middle];
        var difference = right - left;
        return double.IsFinite(difference) ? left + difference / 2 : left / 2 + right / 2;
    }
}
