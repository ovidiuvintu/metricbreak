namespace MetricBreak.Domain.Anomalies;

internal static class RobustStatistics
{
    public static double MedianSorted(double[] sorted, int count)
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
