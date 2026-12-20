namespace MetricBreak.SampleGenerator;

public sealed record Annotation(int Tick, string Type, string Name, string Description);

// Ticks refer to the intended regular grid, even when actual CSV rows are omitted.
public sealed record InjectedEvent(string Id, string Type, int StartTick, int EndTickExclusive,
    string[] Channels, string Description, string? BreakpointName = null, int? ExpectedFirstHitTick = null);
public sealed record Calculation(string Name, string Unit, string Operation, string LeftChannel,
    string? RightChannel, double Scale, double? MaximumIntervalSeconds = null, int Version = 1);
public sealed record Condition(string ChannelName, string Operator, decimal Threshold);
public sealed record Rule(string Name, string Severity, Condition[] Conditions, string? LogicalOperator = null);
public sealed record ScanRecipe(string ChannelName, string Sensitivity, string[] Types);
public sealed record ImportPreset(int SchemaVersion, string Name, Calculation[] CalculatedChannels,
    Rule[] Breakpoints, ScanRecipe[] AnomalyScans);
public sealed record SampleRow(int TimestampTick, decimal?[] Values);

public sealed record Scenario(string Id, string Domain, string Description, int TickCount, int IntervalMilliseconds,
    uint Seed, string[] Channels, string[] Units, Func<int, SampleRow?> Row, Annotation[] Timeline, InjectedEvent[] Events,
    ImportPreset? Preset);

public sealed record EventTruth(string Id, string Type, string[] Channels, string Description,
    int StartTick, int EndTickExclusive, string StartTimestampUtc, string EndTimestampUtcExclusive,
    string? FirstRecordedTimestampUtc, int? FirstRecordedSequence, int? LastRecordedSequence, int? NextRecordedSequence,
    string? BreakpointName, int? ExpectedFirstHitTick, int? ExpectedFirstHitSequence);
public sealed record AnswerKey(int SchemaVersion, string ScenarioId, string Description, uint Seed,
    int NominalGridSamples, int RecordedSamples, int IntervalMilliseconds, string StartTimestampUtc,
    string RecordingSha256, EventTruth[] Events, string[] RulesExpectedNeverToMatch);

internal static class Signal
{
    // Explicit unchecked 32-bit mixing: seed, sample index and channel index determine
    // noise independently of scenario selection, call order, locale or .NET Random version.
    public static decimal Noise(uint seed, int tick, int channel, int amplitude)
    {
        uint hash = unchecked(seed + (uint)tick * 0x9E3779B9u + (uint)channel * 0x85EBCA6Bu);
        hash ^= hash >> 16;
        hash = unchecked(hash * 0x7FEB352Du);
        hash ^= hash >> 15;
        hash = unchecked(hash * 0x846CA68Bu);
        hash ^= hash >> 16;
        return (int)(hash % (uint)(2 * amplitude + 1)) - amplitude;
    }

    public static bool Between(int tick, int start, int end) => tick >= start && tick < end;
    public static decimal Peak(int tick, int center, int halfWidth, decimal height)
    {
        decimal x = Math.Abs(tick - center) / (decimal)halfWidth;
        if (x >= 1) return 0;
        decimal shape = 1 - x * x;
        return height * shape * shape * shape;
    }
}
