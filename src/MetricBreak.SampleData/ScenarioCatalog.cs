using System.Globalization;

namespace MetricBreak.SampleGenerator;

public static class ScenarioCatalog
{
    public static IReadOnlyList<Scenario> All() =>
        [.. FracturingScenarios.All(), .. ChromatographyScenarios.All(), Performance()];

    private static Scenario Performance()
    {
        const uint seed = 32400100;
        string[] channels = Enumerable.Range(1, 100)
            .Select(index => "Signal_" + index.ToString("D3", CultureInfo.InvariantCulture)).ToArray();
        SampleRow Row(int tick)
        {
            decimal?[] values = new decimal?[channels.Length];
            for (int index = 0; index < values.Length; index++)
                values[index] = 1000 + index * 10 + (tick % (100 + index)) + Signal.Noise(seed, tick, index, 3) / 10m;
            return new(tick, values);
        }

        return new("performance-max", "performance", "Supported recording ceiling: 32400 samples and 100 channels.",
            32400, 1000, seed, channels, Enumerable.Repeat("au", channels.Length).ToArray(), Row, [], [], null);
    }
}
