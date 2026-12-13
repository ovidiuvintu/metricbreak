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
            _output.WriteLine($"{preset}: expected={quality.Expected}; correct={quality.Correct}; missed={quality.Missed}; additional={quality.Additional}; precision={FormatPercent(quality.Precision)}; recall={FormatPercent(quality.Recall)}; mean-start-error={(quality.MeanBoundaryError.HasValue ? quality.MeanBoundaryError.Value.ToString("F1") : "n/a")} samples");
            foreach (var report in fixtureReports)
            {
                _output.WriteLine($"  {report.Name}: expected={report.Expected}; correct={report.Correct}; missed={report.Missed}; additional={report.Additional}");
                foreach (var detail in report.Details)
                    _output.WriteLine($"    {detail}");
            }
        }

        Assert.Contains(results, report => report.Preset == AnomalySensitivity.Balanced);
        Assert.True(results.Single(report => report.Preset == AnomalySensitivity.Balanced).Expected > 0);
    }

    [Fact]
    public void OverlappingSuggestionMatchesEpisodeRegardlessOfTriggerPosition()
    {
        var fixture = SyntheticFixtures().Single(item => item.Name == "frozen-sensor");
        var result = Scan(fixture, AnomalySensitivity.Balanced);
        var suggestion = Assert.Single(result.Suggestions, item => item.AnomalyType == AnomalyType.Flatline);
        var episode = Assert.Single(fixture.Expected);

        Assert.Equal((100, 130, 109), (suggestion.StartSequence, suggestion.EndSequence, suggestion.TriggerSequence));
        Assert.Equal(0, EpisodeDistance(suggestion, episode));
        var report = Evaluate(fixture, AnomalySensitivity.Balanced);
        Assert.Equal(1, report.Correct);
        Assert.Equal(0, report.Missed);
        Assert.Equal(0, report.Additional);
    }

    [Fact]
    public void EpisodeMatchingIsOneToOneAndRequiresMatchingTypeScopeAndChannel()
    {
        var fixture = SyntheticFixtures().Single(item => item.Name == "frozen-sensor");
        var match = Assert.Single(Scan(fixture, AnomalySensitivity.Balanced).Suggestions,
            item => item.AnomalyType == AnomalyType.Flatline);
        var duplicate = TestSuggestion(AnomalyScope.Channel, Pressure.Id, AnomalyType.Flatline, 101, 129);
        var wrongChannel = TestSuggestion(AnomalyScope.Channel, Guid.Parse("c7c40e5b-b7ec-4cfd-a32e-0b41c09db0bc"), AnomalyType.Flatline, 100, 129);
        var wrongType = TestSuggestion(AnomalyScope.Channel, Pressure.Id, AnomalyType.Spike, 100, 129);
        var wrongScope = TestSuggestion(AnomalyScope.Recording, null, AnomalyType.Flatline, 100, 129);
        var outsideTolerance = TestSuggestion(AnomalyScope.Channel, Pressure.Id, AnomalyType.Flatline, 138, 140);
        var report = Evaluate(fixture, [match, duplicate, wrongChannel, wrongType, wrongScope, outsideTolerance]);

        Assert.Equal(1, report.Correct);
        Assert.Equal(0, report.Missed);
        Assert.Equal(5, report.Additional);
        var withinTolerance = TestSuggestion(AnomalyScope.Channel, Pressure.Id, AnomalyType.Flatline, 137, 140);
        Assert.Equal(1, Evaluate(fixture, [withinTolerance]).Correct);
        Assert.Equal(1, Evaluate(fixture, [outsideTolerance]).Missed);
        var twoEpisodes = fixture with { Expected = [fixture.Expected[0], fixture.Expected[0]] };
        var singleSuggestion = Evaluate(twoEpisodes, [match]);
        Assert.Equal(1, singleSuggestion.Correct);
        Assert.Equal(1, singleSuggestion.Missed);
    }

    [Fact]
    public void UndefinedQualityMetricsAreNotReportedAsPerfectOrZero()
    {
        var empty = QualityTotal([]);
        Assert.Null(empty.Precision);
        Assert.Null(empty.Recall);
        Assert.Null(empty.MeanBoundaryError);
        var missing = QualityTotal([new FixtureReport("missing", 1, 0, 1, 0, [], [])]);
        Assert.Null(missing.Precision);
        Assert.Equal(0, missing.Recall);
        var extra = QualityTotal([new FixtureReport("extra", 0, 0, 0, 1, [], [])]);
        Assert.Equal(0, extra.Precision);
        Assert.Null(extra.Recall);
    }

    [Theory]
    [InlineData(AnomalySensitivity.Conservative)]
    [InlineData(AnomalySensitivity.Balanced)]
    [InlineData(AnomalySensitivity.Sensitive)]
    public void NewFixturesExposeExpectedStatisticalBehavior(AnomalySensitivity preset)
    {
        var fixtures = SyntheticFixtures();
        foreach (var name in new[] { "irregular-cadence-with-missing-values", "simultaneous-channel-dropout-and-recording-gap" })
        {
            var fixture = fixtures.Single(item => item.Name == name);
            var report = Evaluate(fixture, preset);
            Assert.Equal(fixture.Expected.Count, report.Correct);
            Assert.Equal(0, report.Missed);
            Assert.Equal(0, report.Additional);
        }

        var shutdown = fixtures.Single(item => item.Name == "legitimate-shutdown");
        var suggestions = Scan(shutdown, preset).Suggestions;
        Assert.Contains(suggestions, item => item.AnomalyType == AnomalyType.StepChange && item.StartSequence == 150);
        Assert.Contains(suggestions, item => item.AnomalyType == AnomalyType.Flatline && item.StartSequence == 150);
        Assert.Equal(2, Evaluate(shutdown, preset).Additional);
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

    private static FixtureReport Evaluate(SyntheticFixture fixture, AnomalySensitivity preset) =>
        Evaluate(fixture, Scan(fixture, preset).Suggestions);

    private static FixtureReport Evaluate(SyntheticFixture fixture, IReadOnlyList<AnomalySuggestion> suggestions)
    {
        var unmatched = suggestions.ToList();
        var correct = 0;
        var boundaryErrors = new List<long>();
        var details = new List<string>();

        foreach (var episode in fixture.Expected.OrderBy(static item => item.StartSequence))
        {
            var match = unmatched
                .Where(suggestion => suggestion.AnomalyType == episode.Type &&
                                     suggestion.Scope == episode.Scope &&
                                     suggestion.ChannelId == (episode.Scope == AnomalyScope.Recording ? null : Pressure.Id))
                .Select(suggestion => new
                {
                    Suggestion = suggestion,
                    Distance = EpisodeDistance(suggestion, episode),
                })
                .Where(item => item.Distance <= episode.AcceptableBoundaryError)
                .OrderBy(item => item.Distance)
                .ThenBy(item => item.Suggestion.Id, StringComparer.Ordinal)
                .FirstOrDefault();

            if (match is null)
            {
                details.Add($"MISSED {episode.Name} ({episode.Type}, {episode.StartSequence}-{episode.EndSequence})");
                continue;
            }

            correct++;
            unmatched.Remove(match.Suggestion);
            boundaryErrors.Add(Math.Abs(match.Suggestion.StartSequence - episode.StartSequence));
            details.Add($"MATCH {episode.Name}: {match.Suggestion.StartSequence}-{match.Suggestion.EndSequence}, trigger {match.Suggestion.TriggerSequence}");
        }

        foreach (var suggestion in unmatched)
            details.Add($"ADDITIONAL {suggestion.Scope} {suggestion.AnomalyType}: {suggestion.StartSequence}-{suggestion.EndSequence}, trigger {suggestion.TriggerSequence}");

        var additional = unmatched.Count;
        return new FixtureReport(fixture.Name, fixture.Expected.Count, correct,
            fixture.Expected.Count - correct, additional, boundaryErrors, details);
    }

    private static AnomalySuggestion TestSuggestion(AnomalyScope scope, Guid? channelId, AnomalyType type, long start, long end) =>
        new(RecordingId, "test", AnomalySensitivity.Balanced, scope, channelId,
            scope == AnomalyScope.Channel ? "test channel" : null, type, start, end, start,
            new TelemetryTimestamp(start), new TelemetryTimestamp(end), new TelemetryTimestamp(start),
            0.5, 0.5, "test suggestion");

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
            correct + additional == 0 ? null : correct / (double)(correct + additional),
            expected == 0 ? null : correct / (double)expected,
            boundaryErrors.Length == 0 ? null : boundaryErrors.Average(static value => value));
    }

    private static string FormatPercent(double? value) => value.HasValue ? $"{value.Value:P1}" : "n/a";

    private static long EpisodeDistance(AnomalySuggestion suggestion, ExpectedEpisode episode)
    {
        if (suggestion.StartSequence > episode.EndSequence)
            return suggestion.StartSequence - episode.EndSequence;
        if (suggestion.EndSequence < episode.StartSequence)
            return episode.StartSequence - suggestion.EndSequence;
        return 0;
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
            new("legitimate-shutdown", Shutdown(300), null, []),
            new("irregular-cadence-with-missing-values", MissingValues(300, 120, 129),
                IrregularTimes(300),
                [new ExpectedEpisode("pressure dropout under irregular cadence", AnomalyScope.Channel, AnomalyType.Dropout, 120, 129, 0)]),
            new("simultaneous-channel-dropout-and-recording-gap", MissingValues(300, 150, 159),
                SamplingGapTimes(300, 150),
                [
                    new ExpectedEpisode("missing pressure at recording gap", AnomalyScope.Channel, AnomalyType.Dropout, 150, 159, 0),
                    new ExpectedEpisode("recording gap at missing pressure", AnomalyScope.Recording, AnomalyType.Dropout, 149, 150, 0),
                ]),
            new("recording-sampling-gap", Enumerable.Repeat<double?>(42d, 300).ToArray(),
                SamplingGapTimes(300, 150),
                [new ExpectedEpisode("recording sampling gap", AnomalyScope.Recording, AnomalyType.Dropout, 149, 151, 2)]),
            new("separate-spike-and-dropout", Overlap(300), null,
                [
                    new ExpectedEpisode("pressure spike", AnomalyScope.Channel, AnomalyType.Spike, 100, 100, 16),
                    new ExpectedEpisode("pressure dropout", AnomalyScope.Channel, AnomalyType.Dropout, 180, 189, 4),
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

    private static double?[] Shutdown(int count) => Enumerable.Range(0, count)
        .Select(index => (double?)(index < 150 ? 100d + index % 5 : 0d))
        .ToArray();

    private static long[] IrregularTimes(int count)
    {
        var timestamps = new long[count];
        for (var index = 1; index < count; index++)
            timestamps[index] = timestamps[index - 1] + (index % 2 == 0 ? 400_000_000L : 1_600_000_000L);
        return timestamps;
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
        IReadOnlyList<long> BoundaryErrors,
        IReadOnlyList<string> Details);

    private sealed record QualityReport(
        int Expected,
        int Correct,
        int Missed,
        int Additional,
        double? Precision,
        double? Recall,
        double? MeanBoundaryError);

    private sealed record PresetReport(
        AnomalySensitivity Preset,
        int Expected,
        int Correct,
        int Missed,
        int Additional,
        double? Precision,
        double? Recall,
        double? MeanBoundaryError);
}
