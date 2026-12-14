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
        var increments = new DeterministicSample<double>();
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
            {
                changes++;
                var increment = Math.Abs(number - preceding);
                if (double.IsFinite(increment) && increment > 0)
                    increments.Add(increment);
            }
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
        var median = RobustStatistics.MedianSorted(reservoir.Values, reservoir.Length);
        for (var index = 0; index < reservoir.Length; index++)
            reservoir.Values[index] = Math.Abs(reservoir.Values[index] - median);
        reservoir.Sort();
        var mad = RobustStatistics.MedianSorted(reservoir.Values, reservoir.Length);
        var recurringIncrement = FindRecurringIncrement(increments);
        cancellationToken.ThrowIfCancellationRequested();
        return new ChannelStatistics(channel.Id, channel.Name, sampleCount, valid, sampleCount - valid,
            minimum, maximum, mean, deviation, median, mad, zeros, changes, minimum == maximum,
            valid > DeterministicSample<double>.Capacity, recurringIncrement.Value,
            recurringIncrement.SupportCount, increments.Length);
    }

    private static (double? Value, int SupportCount) FindRecurringIncrement(DeterministicSample<double> increments)
    {
        increments.Sort();
        if (increments.Length < 3)
            return (null, 0);

        var bestValue = 0d;
        var bestCount = 0;
        for (var start = 0; start < increments.Length;)
        {
            var end = start + 1;
            while (end < increments.Length && increments.Values[end] == increments.Values[start])
                end++;
            var count = end - start;
            if (count > bestCount)
            {
                bestValue = increments.Values[start];
                bestCount = count;
            }
            start = end;
        }

        return bestCount >= 3 && bestCount / (double)increments.Length >= 0.2
            ? (bestValue, bestCount)
            : (null, 0);
    }
}
