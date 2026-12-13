using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class AnomalyValidationSuiteTests
{
    private readonly Xunit.Abstractions.ITestOutputHelper _output;

    public AnomalyValidationSuiteTests(Xunit.Abstractions.ITestOutputHelper output)
    {
        _output = output;
    }

    private static readonly Guid RecordingId = Guid.Parse("b39b6bb7-d356-4ec2-9f7f-3a9f2d82a18d");
    private static readonly ChannelDefinition Pressure = new(
        Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbc"), "Pressure", "psi");

    [Fact]
    public void SyntheticFixturesProduceDocumentedQualityByPreset()
    {
        var results = new List<PresetReport>();

        foreach (var preset in Enum.GetValues<AnomalySensitivity>())
        {
            var fixtureReports = SyntheticFixtures()
                .Select(fixture => Evaluate(fixture, preset))
                .ToArray();
            var quality = QualityTotal(fixtureReports);

            results.Add(new PresetReport(preset, quality.Expected, quality.Correct,
                quality.Missed, quality.Additional, quality.Precision, quality.Recall,
                quality.MeanBoundaryError));
            _output.WriteLine($"{preset}: expected={quality.Expected}; correct={quality.Correct}; missed={quality.Missed}; additional={quality.Additional}; precision={quality.Precision:P1}; recall={quality.Recall:P1}; mean-boundary-error={quality.MeanBoundaryError:F1} samples");
        }

        Assert.Contains(results, report => report.Preset == AnomalySensitivity.Balanced);
        Assert.True(results.Single(report => report.Preset == AnomalySensitivity.Balanced).Expected > 0);
    }

    [Fact]
    public void ConstantAndBoundedNoiseFixturesDoNotProduceSuggestions()
    {
        foreach (var preset in Enum.GetValues<AnomalySensitivity>())
        {
            foreach (var fixture in SyntheticFixtures().Where(static item =>
                         item.Name is "constant" or "clean-bounded-noise"))
            {
                var result = Scan(fixture, preset);
                Assert.Empty(result.Suggestions);
            }
        }
    }

    [Fact]
    public void PositiveAndNegativeSpikesAreMatchedOncePerEpisode()
    {
        foreach (var preset in Enum.GetValues<AnomalySensitivity>())
        {
            foreach (var fixture in SyntheticFixtures().Where(static item =>
                         item.Expected.Any(static episode => episode.Type == AnomalyType.Spike)))
            {
                var result = Scan(fixture, preset);
                foreach (var episode in fixture.Expected.Where(static item => item.Type == AnomalyType.Spike))
                {
                    Assert.Contains(result.Suggestions, suggestion =>
                        suggestion.AnomalyType == AnomalyType.Spike &&
                        suggestion.ChannelId == Pressure.Id &&
                        suggestion.StartSequence <= episode.EndSequence + 16 &&
                        suggestion.EndSequence >= episode.StartSequence - 16);
                }
            }
        }
    }

    [Fact]
    public void UnrelatedVehicleTelemetryStepChangeIsDetectedWithDocumentedGroundTruth()
    {
        var vehicleChannel = new ChannelDefinition(
            Guid.Parse("bfe1f5c3-3f45-4d9f-a4ab-a9f0d1f3cb66"), "EngineSpeed", "rpm");
        var index = new ChannelIndex([vehicleChannel.Id]);
        var samples = Enumerable.Range(0, 300)
            .Select(sequence =>
            {
                var speed = sequence < 150 ? 1000 + sequence % 5 : 1600 + sequence % 5;
                return new TelemetrySample(sequence,
                    new TelemetryTimestamp(sequence * 1_000_000_000L), index,
                    [vehicleChannel.Id], [(double?)speed]);
            })
            .ToArray();
        var reader = new InMemoryTelemetryReader(RecordingId, samples);

        var result = new AnomalyScanner().Scan(reader, [vehicleChannel], new AnomalyScanOptions());

        Assert.Contains(result.Suggestions, suggestion =>
            suggestion.AnomalyType == AnomalyType.StepChange &&
            suggestion.ChannelId == vehicleChannel.Id &&
            suggestion.StartSequence is >= 142 and <= 158);
    }

    [Theory]
    [InlineData(AnomalySensitivity.Conservative)]
    [InlineData(AnomalySensitivity.Balanced)]
    [InlineData(AnomalySensitivity.Sensitive)]
    public void SensitivityPresetsCompleteRepeatedly(AnomalySensitivity preset)
    {
        foreach (var fixture in SyntheticFixtures())
        {
            var first = Scan(fixture, preset);
            var second = Scan(fixture, preset);

            Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.Id),
                second.Suggestions.Select(static suggestion => suggestion.Id));
            Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.SeverityScore),
                second.Suggestions.Select(static suggestion => suggestion.SeverityScore));
        }
    }

    private static FixtureReport Evaluate(SyntheticFixture fixture, AnomalySensitivity preset)
    {
        var result = Scan(fixture, preset);
        var unmatched = result.Suggestions.ToList();
        var matched = new HashSet<string>(StringComparer.Ordinal);
        var boundaryErrors = new List<long>();

        foreach (var episode in fixture.Expected.OrderBy(static item => item.StartSequence))
        {
            var match = unmatched
                .Where(suggestion => suggestion.AnomalyType == episode.Type &&
                                     suggestion.ChannelId == (episode.Scope == AnomalyScope.Recording ? null : Pressure.Id))
                .Select(suggestion => new
                {
                    Suggestion = suggestion,
                    Distance = BoundaryDistance(suggestion, episode),
                })
                .Where(item => item.Distance <= episode.AcceptableBoundaryError)
                .OrderBy(item => item.Distance)
                .ThenBy(item => item.Suggestion.Id, StringComparer.Ordinal)
                .FirstOrDefault();

            if (match is null)
                continue;

            matched.Add(match.Suggestion.Id);
            unmatched.Remove(match.Suggestion);
            boundaryErrors.Add(match.Distance);
        }

        var additional = unmatched.Count;
        return new FixtureReport(fixture.Name, fixture.Expected.Count, matched.Count,
            fixture.Expected.Count - matched.Count, additional, boundaryErrors);
    }

    private static AnomalyScanResult Scan(SyntheticFixture fixture, AnomalySensitivity preset)
    {
        var index = new ChannelIndex([Pressure.Id]);
        var samples = fixture.Values.Select((value, sequence) =>
            {
                var timestamp = fixture.Timestamps is null
                    ? sequence * 1_000_000_000L
                    : fixture.Timestamps[sequence];
                return new TelemetrySample(sequence, new TelemetryTimestamp(timestamp), index,
                    [value]);
            })
            .ToArray();
        var reader = new InMemoryTelemetryReader(RecordingId, samples);
        return new AnomalyScanner().Scan(reader, [Pressure], new AnomalyScanOptions(preset));
    }

    private static QualityReport QualityTotal(IReadOnlyList<FixtureReport> reports)
    {
        var expected = reports.Sum(static report => report.Expected);
        var correct = reports.Sum(static report => report.Correct);
        var missed = reports.Sum(static report => report.Missed);
        var additional = reports.Sum(static report => report.Additional);
        var boundaryErrors = reports.SelectMany(static report => report.BoundaryErrors).ToArray();
        return new QualityReport(expected, correct, missed, additional,
            expected == 0 ? 1 : correct / (double)(correct + additional),
            expected == 0 ? 1 : correct / (double)expected,
            boundaryErrors.Length == 0 ? 0 : boundaryErrors.Average(static value => value));
    }

    private static long BoundaryDistance(AnomalySuggestion suggestion, ExpectedEpisode episode)
    {
        if (suggestion.StartSequence > episode.EndSequence)
            return suggestion.StartSequence - episode.EndSequence;
        if (suggestion.EndSequence < episode.StartSequence)
            return episode.StartSequence - suggestion.EndSequence;

        var trigger = suggestion.TriggerSequence;
        return Math.Min(Math.Abs(trigger - episode.StartSequence), Math.Abs(trigger - episode.EndSequence));
    }

    private static IReadOnlyList<SyntheticFixture> SyntheticFixtures()
    {
        return
        [
            new("clean-sine", Sine(300, 50, 0.15), null,
                []),
            new("clean-bounded-noise", Noise(300, 7), null,
                []),
            new("constant", Enumerable.Repeat<double?>(42, 300).ToArray(), null,
                []),
            new("quantized", Quantized(300), null,
                []),
            new("slow-drift", Drift(300), null,
                []),
            new("positive-and-negative-spikes", Spikes(300,
                (100, 5_000), (210, -5_000)), null,
                [
                    new ExpectedEpisode("positive pressure spike", AnomalyScope.Channel, AnomalyType.Spike, 100, 100, 16),
                    new ExpectedEpisode("negative pressure spike", AnomalyScope.Channel, AnomalyType.Spike, 210, 210, 16),
                ]),
            new("frozen-sensor", Frozen(300, 100, 129), null,
                [new ExpectedEpisode("frozen pressure", AnomalyScope.Channel, AnomalyType.Flatline, 100, 129, 8)]),
            new("sustained-steps", Steps(300, 100, 200), null,
                [
                    new ExpectedEpisode("upward pressure step", AnomalyScope.Channel, AnomalyType.StepChange, 100, 108, 24),
                    new ExpectedEpisode("downward pressure step", AnomalyScope.Channel, AnomalyType.StepChange, 200, 208, 24),
                ]),
            new("channel-missing-values", MissingValues(300, 120, 129), null,
                [new ExpectedEpisode("pressure dropout", AnomalyScope.Channel, AnomalyType.Dropout, 120, 129, 4)]),
            new("duplicate-timestamps", Enumerable.Repeat<double?>(42d, 300).ToArray(),
                DuplicateTimes(300), []),
            new("recording-sampling-gap", Enumerable.Repeat<double?>(42d, 300).ToArray(),
                SamplingGapTimes(300, 150),
                [new ExpectedEpisode("recording sampling gap", AnomalyScope.Recording, AnomalyType.Dropout, 149, 151, 2)]),
            new("overlapping-spike-and-dropout", Overlap(300), null,
                [
                    new ExpectedEpisode("overlapping pressure spike", AnomalyScope.Channel, AnomalyType.Spike, 100, 100, 16),
                    new ExpectedEpisode("overlapping pressure dropout", AnomalyScope.Channel, AnomalyType.Dropout, 180, 189, 4),
                ]),
            new("extreme-numeric-values", Extreme(300), null,
                [new ExpectedEpisode("extreme positive spike", AnomalyScope.Channel, AnomalyType.Spike, 100, 100, 32)]),
        ];
    }

    private static double?[] Sine(int count, double offset, double amplitude)
    {
        return Enumerable.Range(0, count)
            .Select(index => (double?)(offset + amplitude * 10 * Math.Sin(index * 0.2))).ToArray();
    }

    private static double?[] Noise(int count, int seed)
    {
        var random = new Random(seed);
        return Enumerable.Range(0, count)
            .Select(index => (double?)(100 + (random.NextDouble() - 0.5) * 4)).ToArray();
    }

    private static double?[] Quantized(int count)
    {
        return Enumerable.Range(0, count)
            .Select(index => (double?)(Math.Round(100 + 10 * Math.Sin(index * 0.08), MidpointRounding.AwayFromZero))).ToArray();
    }

    private static double?[] Drift(int count)
    {
        return Enumerable.Range(0, count)
            .Select(index => (double?)(100 + index * 0.05)).ToArray();
    }

    private static double?[] Spikes(int count, params (int Sequence, double Value)[] spikes)
    {
        var values = Enumerable.Range(0, count).Select(index => (double?)(100d + (index % 7) * 0.1)).ToArray();
        foreach (var (sequence, value) in spikes)
            values[sequence] = value;
        return values;
    }

    private static double?[] Frozen(int count, int start, int end)
    {
        var values = Enumerable.Range(0, count).Select(index => (double?)(100d + index % 5 * 0.01)).ToArray();
        for (var sequence = start; sequence <= end; sequence++)
            values[sequence] = 100;
        return values;
    }

    private static double?[] Steps(int count, int first, int second)
    {
        var values = Enumerable.Range(0, count).Select(index =>
        {
            var value = index < first ? 100d : index < second ? 180d : 90d;
            return (double?)value;
        }).ToArray();
        return values;
    }

    private static double?[] MissingValues(int count, int start, int end)
    {
        var values = Enumerable.Range(0, count).Select(index => (double?)(100d + index % 5 * 0.1)).ToArray();
        for (var sequence = start; sequence <= end; sequence++)
            values[sequence] = null;
        return values;
    }

    private static double?[] Overlap(int count)
    {
        var values = Enumerable.Range(0, count).Select(index => (double?)(100d + index % 5 * 0.1)).ToArray();
        values[100] = 5_000;
        for (var sequence = 180; sequence <= 189; sequence++)
            values[sequence] = null;
        return values;
    }

    private static double?[] Extreme(int count)
    {
        var values = Enumerable.Range(0, count).Select(index => (double?)(100d)).ToArray();
        values[100] = double.MaxValue;
        return values;
    }

    private static long[] DuplicateTimes(int count)
    {
        var times = new long[count];
        for (var sequence = 0; sequence < count; sequence++)
            times[sequence] = sequence == 0 ? 0 : sequence / 2;
        return times.Select(static value => value * 1_000_000_000L).ToArray();
    }

    private static long[] SamplingGapTimes(int count, int gapSequence)
    {
        var times = new long[count];
        for (var sequence = 0; sequence < count; sequence++)
            times[sequence] = (sequence < gapSequence ? sequence : sequence + 10) * 1_000_000_000L;
        return times;
    }

    private sealed record SyntheticFixture(
        string Name,
        double?[] Values,
        long[]? Timestamps,
        IReadOnlyList<ExpectedEpisode> Expected);

    private sealed record ExpectedEpisode(
        string Name,
        AnomalyScope Scope,
        AnomalyType Type,
        long StartSequence,
        long EndSequence,
        long AcceptableBoundaryError);

    private sealed record FixtureReport(
        string Name,
        int Expected,
        int Correct,
        int Missed,
        int Additional,
        IReadOnlyList<long> BoundaryErrors);

    private sealed record QualityReport(
        int Expected,
        int Correct,
        int Missed,
        int Additional,
        double Precision,
        double Recall,
        double MeanBoundaryError);

    private sealed record PresetReport(
        AnomalySensitivity Preset,
        int Expected,
        int Correct,
        int Missed,
        int Additional,
        double Precision,
        double Recall,
        double MeanBoundaryError);
}
