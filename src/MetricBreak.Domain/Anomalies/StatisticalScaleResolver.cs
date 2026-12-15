namespace MetricBreak.Domain.Anomalies;

public enum StatisticalScaleMethod
{
    Unavailable,
    MedianAbsoluteDeviation,
    InterquartileRange,
    RecurringIncrement,
}

internal readonly record struct StatisticalScaleResolution(
    double? Scale,
    StatisticalScaleMethod Method,
    int SupportCount,
    double ConfidenceFactor);

internal static class StatisticalScaleResolver
{
    private const double _madToSigma = 1.4826;
    private const double _iqrToSigma = 1.349;

    public static StatisticalScaleResolution Resolve(
        double median,
        double mad,
        double interquartileRange,
        int sampleCount,
        ChannelStatistics? channelStatistics)
    {
        var resolutionLimit = FloatingPointResolution(median) * 2;
        var madScale = mad * _madToSigma;
        if (double.IsFinite(madScale) && madScale > resolutionLimit)
            return new StatisticalScaleResolution(madScale, StatisticalScaleMethod.MedianAbsoluteDeviation,
                sampleCount, 1);

        var iqrScale = interquartileRange / _iqrToSigma;
        var hasIqrScale = double.IsFinite(iqrScale) && iqrScale > resolutionLimit;
        var recurringIncrement = channelStatistics?.RecurringIncrementScale ?? double.NaN;
        var recurringSupportCount = channelStatistics?.RecurringIncrementSupportCount ?? 0;
        var nonZeroIncrementSampleCount = channelStatistics?.NonZeroIncrementSampleCount ?? 0;
        var hasRecurringIncrement = double.IsFinite(recurringIncrement) && recurringIncrement > resolutionLimit &&
            recurringSupportCount >= 3 && nonZeroIncrementSampleCount > 0 &&
            recurringSupportCount / (double)nonZeroIncrementSampleCount >= 0.2;
        if (hasRecurringIncrement && (!hasIqrScale || recurringIncrement > iqrScale))
        {
            var confidence = Math.Min(0.8, 0.5 + recurringSupportCount / 60d);
            return new StatisticalScaleResolution(recurringIncrement, StatisticalScaleMethod.RecurringIncrement,
                recurringSupportCount, confidence);
        }
        if (hasIqrScale)
            return new StatisticalScaleResolution(iqrScale, StatisticalScaleMethod.InterquartileRange,
                sampleCount, 0.8);

        return new StatisticalScaleResolution(null, StatisticalScaleMethod.Unavailable, 0, 0.5);
    }

    public static bool IsMeaningfulMad(double median, double mad)
    {
        var scale = mad * _madToSigma;
        return double.IsFinite(scale) && scale > FloatingPointResolution(median) * 2;
    }

    public static double QuantileSorted(double[] sorted, int count, double quantile)
    {
        var position = (count - 1) * quantile;
        var lowerIndex = (int)position;
        var upperIndex = Math.Min(lowerIndex + 1, count - 1);
        var fraction = position - lowerIndex;
        var lower = sorted[lowerIndex];
        var difference = sorted[upperIndex] - lower;
        return double.IsFinite(difference)
            ? lower + difference * fraction
            : lower * (1 - fraction) + sorted[upperIndex] * fraction;
    }

    private static double FloatingPointResolution(double value)
    {
        if (!double.IsFinite(value))
            return double.MaxValue;
        var next = value >= 0 ? Math.BitIncrement(value) : Math.BitDecrement(value);
        var resolution = Math.Abs(next - value);
        return double.IsFinite(resolution) ? resolution : double.MaxValue;
    }
}
