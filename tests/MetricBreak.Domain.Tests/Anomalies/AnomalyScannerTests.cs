using System.Runtime.CompilerServices;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;
using MetricBreak.Ingestion;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class AnomalyScannerTests
{
    private static readonly Guid _recordingId = Guid.Parse("e130bdee-a918-4d54-bff4-c632c05e6d70");
    private static readonly ChannelDefinition _pressure = new(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbc"), "Pressure", "psi");

    [Fact]
    public void ScanRunsDetectorsWithStableEvidenceSuggestionsAndBreakpointIds()
    {
        var values = Enumerable.Range(0, 180).Select(index => (double?)(100 + index % 3)).ToArray();
        values[25] = 1000;
        values[50] = null;
        values[51] = double.NaN;
        for (var index = 80; index < 105; index++) values[index] = 250;
        for (var index = 130; index < 150; index++) values[index] = 500;
        var times = Enumerable.Range(0, values.Length)
            .Select(index => (long)(index < 165 ? index : index + 100) * 1_000_000_000L).ToArray();
        var reader = Reader(values, times);
        var before = reader.Read(25);
        var scanner = new AnomalyScanner();

        var first = scanner.Scan(reader, [_pressure]);
        var second = scanner.Scan(reader, [_pressure]);

        Assert.Equal(values.Length, first.SamplesAnalyzed);
        Assert.Equal(1, first.NumericChannelsAnalyzed);
        Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.Id),
            second.Suggestions.Select(static suggestion => suggestion.Id));
        Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.SeverityScore),
            second.Suggestions.Select(static suggestion => suggestion.SeverityScore));
        Assert.Contains(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.Spike);
        Assert.Contains(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.Flatline);
        Assert.Contains(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.StepChange);
        Assert.Contains(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.Dropout);
        Assert.All(first.Suggestions, suggestion => Assert.NotNull(suggestion.Evidence));
        Assert.All(first.Suggestions, suggestion => Assert.Equal(suggestion.SeverityScore,
            AnomalyScorer.Score(suggestion.Evidence!, new AnomalyScanOptions()).Severity));
        var spike = Assert.Single(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.Spike);
        Assert.IsType<SpikeEvidence>(spike.Evidence);
        Assert.IsType<ConditionalBreakpoint>(spike.SuggestedBreakpoint);
        Assert.Equal(spike.SuggestedBreakpoint!.Id,
            Assert.Single(second.Suggestions, suggestion => suggestion.Id == spike.Id).SuggestedBreakpoint!.Id);
        Assert.Same(before, reader.Read(25));
    }

    [Fact]
    public void ScanRanksDeterministicallyAndReportsTruncationAndOverallMaximum()
    {
        var values = Enumerable.Range(0, 90).Select(static _ => (double?)1).ToArray();
        for (var index = 2; index < values.Length; index += 3) values[index] = null;
        var options = new AnomalyScanOptions(maximumSuggestions: 2);
        var scanner = new AnomalyScanner();
        var first = scanner.Scan(Reader(values), [_pressure], options);
        var second = scanner.Scan(Reader(values), [_pressure], options);

        Assert.True(first.Truncated);
        Assert.True(first.TotalSuggestionCount > first.Suggestions.Count);
        Assert.Equal(first.TotalSuggestionCount, first.EligibleSuggestionCount);
        Assert.Equal(first.TotalSuggestionCount - first.Suggestions.Count, first.OmittedSuggestionCount);
        Assert.Equal(first.TotalSuggestionCount, first.EligibleCountsByType.Values.Sum());
        Assert.Equal(first.Suggestions.Count, first.ReturnedCountsByType.Values.Sum());
        Assert.Equal(first.TotalSuggestionCount, second.TotalSuggestionCount);
        Assert.Equal(first.MaximumSeverity, second.MaximumSeverity);
        Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.Id),
            second.Suggestions.Select(static suggestion => suggestion.Id));
        Assert.Equal(first.MaximumSeverity, first.Suggestions.Max(static suggestion => suggestion.SeverityScore));
        Assert.Equal(first.Suggestions.OrderByDescending(static suggestion => suggestion.SeverityScore)
            .ThenByDescending(static suggestion => suggestion.Confidence)
            .ThenBy(static suggestion => suggestion.StartSequence)
            .Select(static suggestion => suggestion.Id), first.Suggestions.Select(static suggestion => suggestion.Id));
    }

    [Fact]
    public void FiltersAreAppliedBeforeLimitAndPreserveSuggestionIdentities()
    {
        var other = new ChannelDefinition(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbd"), "Other", null);
        var samples = Enumerable.Range(0, 180).Select(index => new TelemetrySample(index,
            new TelemetryTimestamp(index * 1_000_000_000L), new Dictionary<Guid, double?>
            {
                [_pressure.Id] = index % 6 == 0 ? null : index % 3,
                [other.Id] = index % 8 == 0 ? null : index % 4,
            })).ToArray();
        var reader = new InMemoryTelemetryReader(_recordingId, samples);
        var scanner = new AnomalyScanner();
        var all = scanner.Scan(reader, [_pressure, other], new AnomalyScanOptions(maximumSuggestions: 1000));
        var global = scanner.Scan(reader, [_pressure, other], new AnomalyScanOptions(maximumSuggestions: 1));
        var channelId = global.Suggestions[0].ChannelId == _pressure.Id ? other.Id : _pressure.Id;
        var expected = all.Suggestions.Where(item => item.ChannelId == channelId && item.AnomalyType == AnomalyType.Dropout).ToArray();
        Assert.True(expected.Length > 1);

        var filtered = scanner.Scan(reader, [_pressure, other],
            new AnomalyScanOptions(maximumSuggestions: 1, anomalyType: AnomalyType.Dropout, channelId: channelId));
        Assert.True(filtered.Truncated);
        Assert.Equal(expected.Length, filtered.TotalSuggestionCount);
        Assert.Equal(expected[0].Id, Assert.Single(filtered.Suggestions).Id);
        Assert.DoesNotContain(global.Suggestions, item => item.Id == filtered.Suggestions[0].Id);
        var empty = scanner.Scan(reader, [_pressure, other], new AnomalyScanOptions(anomalyType: AnomalyType.Flatline));
        Assert.Empty(empty.Suggestions);
        Assert.Equal(0, empty.TotalSuggestionCount);
        Assert.Throws<ArgumentException>(() => scanner.Scan(reader, [_pressure], new AnomalyScanOptions(channelId: other.Id)));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(anomalyType: (AnomalyType)999));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(channelId: Guid.Empty));
    }

    [Fact]
    public void CancellationThrowsAndProgressReportsCompletionOnlyAfterFullScan()
    {
        var reader = Reader(Enumerable.Range(0, 80).Select(static _ => (double?)1).ToArray());
        var progress = new List<AnomalyScanProgress>();
        var result = new AnomalyScanner().Scan(reader, [_pressure], progress: new InlineProgress(progress.Add));
        Assert.Equal(AnomalyScanStage.Completed, progress[^1].Stage);
        Assert.Equal(0, result.TotalSuggestionCount);

        using var source = new CancellationTokenSource();
        var cancellingReader = new CancellingReader(reader, source);
        Assert.Throws<OperationCanceledException>(() => new AnomalyScanner().Scan(
            cancellingReader, [_pressure], cancellationToken: source.Token));
    }

    [Fact]
    public void BuiltInSnapshotReadersReturnStableSamplesUnderConcurrentReads()
    {
        var samples = Enumerable.Range(0, 100).Select(sequence => new TelemetrySample(sequence,
            new TelemetryTimestamp(sequence), new Dictionary<Guid, double?> { [_pressure.Id] = sequence }))
            .ToArray();
        ITelemetryReader[] readers =
        [
            new InMemoryTelemetryReader(_recordingId, samples),
            new IndexedTelemetryReader(_recordingId, samples),
            new CsvTelemetryReader(_recordingId, new CsvTelemetryResult([_pressure], samples)),
        ];

        foreach (var reader in readers)
        {
            Assert.IsAssignableFrom<IConcurrentTelemetryReader>(reader);
            Parallel.For(0, 10_000, index =>
            {
                var sequence = index % samples.Length;
                Assert.Same(samples[sequence], reader.Read(sequence));
                Assert.Equal(sequence, reader.Read(sequence).GetValue(_pressure.Id));
            });
        }
    }

    [Fact]
    public void MultiChannelProgressCountsActualCompletionsAndResultsMatchSerialReader()
    {
        var channels = Enumerable.Range(0, 8)
            .Select(index => new ChannelDefinition(Guid.NewGuid(), $"Channel {index}", null))
            .ToArray();
        var samples = Enumerable.Range(0, 300).Select(sequence => new TelemetrySample(sequence,
            new TelemetryTimestamp(sequence * 1_000_000_000L),
            channels.ToDictionary(channel => channel.Id, channel => sequence % 11 == 0 ? (double?)null : sequence % 7)))
            .ToArray();
        var concurrent = new InMemoryTelemetryReader(_recordingId, samples);
        var serial = new NonConcurrentReader(concurrent);
        var updates = new List<AnomalyScanProgress>();
        var scanner = new AnomalyScanner();
        var options = new AnomalyScanOptions(maximumSuggestions: 20);

        var expected = scanner.Scan(serial, channels, options);
        for (var iteration = 0; iteration < 4; iteration++)
        {
            updates.Clear();
            var actual = scanner.Scan(concurrent, channels, options, new InlineProgress(updates.Add));
            Assert.Equal(Enumerable.Range(0, channels.Length + 1), updates
                .Where(update => update.Stage == AnomalyScanStage.Detecting)
                .Select(update => update.CompletedChannels));
            Assert.Equal(AnomalyScanStage.Completed, updates[^1].Stage);
            Assert.Equal(expected.TotalSuggestionCount, actual.TotalSuggestionCount);
            Assert.Equal(expected.MaximumSeverity, actual.MaximumSeverity);
            Assert.Equal(expected.Truncated, actual.Truncated);
            Assert.Equal(expected.Suggestions.Select(suggestion => (suggestion.Id, suggestion.SeverityScore, suggestion.Confidence)),
                actual.Suggestions.Select(suggestion => (suggestion.Id, suggestion.SeverityScore, suggestion.Confidence)));
        }
        Assert.False(serial.ConcurrentReadObserved);
    }

    [Theory]
    [InlineData(AnomalyScanStage.ProfilingCadence)]
    [InlineData(AnomalyScanStage.ProfilingChannels)]
    [InlineData(AnomalyScanStage.Detecting)]
    public void CancellationAtScanStageDoesNotReportCompletion(AnomalyScanStage stage)
    {
        using var source = new CancellationTokenSource();
        var updates = new List<AnomalyScanProgress>();
        var progress = new InlineProgress(update =>
        {
            updates.Add(update);
            if (update.Stage == stage)
                source.Cancel();
        });

        Assert.ThrowsAny<OperationCanceledException>(() => new AnomalyScanner().Scan(
            Reader(Enumerable.Repeat<double?>(1, 100).ToArray()), [_pressure],
            progress: progress, cancellationToken: source.Token));
        Assert.DoesNotContain(updates, update => update.Stage == AnomalyScanStage.Completed);
    }

    [Fact]
    public void CancellationAfterChannelCompletionDoesNotReturnPartialResults()
    {
        using var source = new CancellationTokenSource();
        var channels = new[] { _pressure, new ChannelDefinition(Guid.NewGuid(), "Other", null) };
        var updates = new List<AnomalyScanProgress>();
        var progress = new InlineProgress(update =>
        {
            updates.Add(update);
            if (update.Stage == AnomalyScanStage.Detecting && update.CompletedChannels == 1)
                source.Cancel();
        });

        Assert.ThrowsAny<OperationCanceledException>(() => new AnomalyScanner().Scan(
            Reader(Enumerable.Repeat<double?>(1, 100).ToArray()), channels,
            progress: progress, cancellationToken: source.Token));
        Assert.DoesNotContain(updates, update => update.Stage == AnomalyScanStage.Completed);
    }

    [Fact]
    public void ParallelCancellationDoesNotHideProgressFailure()
    {
        using var source = new CancellationTokenSource();
        var channels = new[] { _pressure, new ChannelDefinition(Guid.NewGuid(), "Other", null) };
        var failure = new InvalidOperationException("Progress callback failed");
        var progress = new InlineProgress(update =>
        {
            if (update.Stage == AnomalyScanStage.Detecting && update.CompletedChannels > 0)
            {
                source.Cancel();
                throw failure;
            }
        });

        var exception = Record.Exception(() => new AnomalyScanner().Scan(
            Reader(Enumerable.Repeat<double?>(1, 100).ToArray()), channels,
            progress: progress, cancellationToken: source.Token));
        Assert.NotNull(exception);
        Assert.True(ReferenceEquals(exception, failure) ||
            exception is AggregateException aggregate && aggregate.Flatten().InnerExceptions.Contains(failure));
    }

    [Fact]
    public void UnrelatedCancellationExceptionIsNotReportedAsScanCancellation()
    {
        using var otherSource = new CancellationTokenSource();
        var channels = new[] { _pressure, new ChannelDefinition(Guid.NewGuid(), "Other", null) };
        var failure = new OperationCanceledException("Unrelated operation", otherSource.Token);
        var progress = new InlineProgress(update =>
        {
            if (update.Stage == AnomalyScanStage.Detecting && update.CompletedChannels > 0)
                throw failure;
        });

        var exception = Assert.Throws<AggregateException>(() => new AnomalyScanner().Scan(
            Reader(Enumerable.Repeat<double?>(1, 100).ToArray()), channels, progress: progress));
        Assert.Contains(failure, exception.Flatten().InnerExceptions);
    }

    [Fact]
    public void ReleasedScanResultsCanBeCollectedWhileScannerAndReaderRemainAlive()
    {
        var reader = Reader(Enumerable.Range(0, 1000).Select(index => index % 3 == 0 ? (double?)null : 1).ToArray());
        var scanner = new AnomalyScanner();
        var references = Enumerable.Range(0, 3).SelectMany(_ => ScanAndRelease(scanner, reader)).ToArray();

        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();

        Assert.All(references, reference => Assert.False(reference.IsAlive));
        GC.KeepAlive(scanner);
        GC.KeepAlive(reader);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static WeakReference[] ScanAndRelease(AnomalyScanner scanner, ITelemetryReader reader)
    {
        var result = scanner.Scan(reader, [_pressure], new AnomalyScanOptions(maximumSuggestions: 100));
        Assert.NotEmpty(result.Suggestions);
        return [new WeakReference(result), new WeakReference(result.Suggestions[0])];
    }

    [Fact]
    public void ScanRejectsRecordingsBeyondSupportedSampleAndChannelLimits()
    {
        var oversizedReader = Reader(Enumerable.Repeat<double?>(1, RecordingLimits.MaximumAnomalyScanSamples + 1).ToArray());
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanner().Scan(oversizedReader, [_pressure]));

        var targetReader = Reader(Enumerable.Repeat<double?>(1, RecordingLimits.MaximumAnomalyScanSamples).ToArray());
        var targetResult = new AnomalyScanner().Scan(targetReader, [_pressure]);
        Assert.Equal(RecordingLimits.MaximumAnomalyScanSamples, targetResult.SamplesAnalyzed);

        var reader = Reader([1]);
        var tooManyChannels = Enumerable.Range(0, RecordingLimits.MaximumChannels + 1)
            .Select(index => new ChannelDefinition(Guid.NewGuid(), $"Channel{index}", null))
            .ToArray();
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanner().Scan(reader, tooManyChannels));
    }

    [Fact]
    public void RepeatedLargeCandidateScansRemainDeterministicAndDoNotRetainPartialState()
    {
        var values = Enumerable.Range(0, 2_000)
            .Select(index => index % 7 == 0 ? (double?)null : index % 5 == 0 ? (double?)1_000 : (double?)1)
            .ToArray();
        var reader = Reader(values);
        var scanner = new AnomalyScanner();

        var first = scanner.Scan(reader, [_pressure], new AnomalyScanOptions(maximumSuggestions: 100));
        for (var iteration = 0; iteration < 20; iteration++)
        {
            var repeated = scanner.Scan(reader, [_pressure], new AnomalyScanOptions(maximumSuggestions: 100));
            Assert.Equal(first.TotalSuggestionCount, repeated.TotalSuggestionCount);
            Assert.Equal(first.MaximumSeverity, repeated.MaximumSeverity);
            Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.Id),
                repeated.Suggestions.Select(static suggestion => suggestion.Id));
        }

        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();
        Assert.Equal(100, first.Suggestions.Count);
    }

    [Fact]
    public void NonNumericChannelsAreExcludedAndOptionsAreBounded()
    {
        var channel = new ChannelDefinition(Guid.NewGuid(), "Status", null, ChannelValueType.Boolean);
        var reader = Reader(Enumerable.Repeat<double?>(1, 12).ToArray());
        var result = new AnomalyScanner().Scan(reader, [channel]);
        Assert.Equal(0, result.NumericChannelsAnalyzed);
        Assert.Empty(result.Suggestions);
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(maximumSuggestions: 0));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(maximumSuggestions: 10_001));
    }

    private static InMemoryTelemetryReader Reader(double?[] values, long[]? times = null) => new(
        _recordingId, values.Select((value, index) => new TelemetrySample(index,
            new TelemetryTimestamp(times?[index] ?? index * 1_000_000_000L),
            new Dictionary<Guid, double?> { [_pressure.Id] = value })));

    private sealed class InlineProgress(Action<AnomalyScanProgress> report) : IProgress<AnomalyScanProgress>
    {
        public void Report(AnomalyScanProgress value) => report(value);
    }

    private sealed class NonConcurrentReader(ITelemetryReader inner) : ITelemetryReader
    {
        private int _activeReads;
        private int _concurrentReadObserved;
        public Guid RecordingId => inner.RecordingId;
        public long SampleCount => inner.SampleCount;
        public bool ConcurrentReadObserved => Volatile.Read(ref _concurrentReadObserved) != 0;

        public TelemetrySample Read(long sequenceNumber)
        {
            if (Interlocked.Increment(ref _activeReads) != 1)
                Interlocked.Exchange(ref _concurrentReadObserved, 1);
            try
            {
                return inner.Read(sequenceNumber);
            }
            finally
            {
                Interlocked.Decrement(ref _activeReads);
            }
        }
    }

    private sealed class CancellingReader(ITelemetryReader inner, CancellationTokenSource source) : ITelemetryReader
    {
        public Guid RecordingId => inner.RecordingId;
        public long SampleCount => inner.SampleCount;

        public TelemetrySample Read(long sequenceNumber)
        {
            var sample = inner.Read(sequenceNumber);
            source.Cancel();
            return sample;
        }
    }
}
