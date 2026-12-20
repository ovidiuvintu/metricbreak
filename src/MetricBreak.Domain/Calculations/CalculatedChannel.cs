using System.Security.Cryptography;
using System.Text.Json;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Calculations;

/// <summary>Version 1 formulas reference recorded numeric channel names, never executable code.</summary>
public sealed record CalculatedChannel(
    string Name, string? Unit, string Operation, string LeftChannel, string? RightChannel = null,
    double Scale = 1, double? MaximumIntervalSeconds = null, bool ResetAtStage = false, int Version = 1);

public sealed record CalculatedRecording(
    ITelemetryReader Reader, IReadOnlyList<ChannelDefinition> Channels,
    IReadOnlyList<CalculatedChannel> Definitions);

public static class CalculatedChannelEngine
{
    public const int MaximumDefinitions = 16;

    public static CalculatedRecording Apply(ITelemetryReader source, IReadOnlyList<ChannelDefinition> channels,
        IReadOnlyList<CalculatedChannel>? definitions, IReadOnlyCollection<long>? stageStarts = null,
        CancellationToken cancellationToken = default)
    {
        if (definitions is null || definitions.Count == 0)
            return new(source, channels, []);
        if (definitions.Count > MaximumDefinitions || channels.Count + definitions.Count > RecordingLimits.MaximumChannels ||
            source.SampleCount > RecordingLimits.MaximumSamples)
            throw new ArgumentException("Calculated channels exceed the recording limits.");

        var names = new HashSet<string>(channels.Select(c => c.Name), StringComparer.OrdinalIgnoreCase);
        var inputs = channels.ToDictionary(c => c.Name, StringComparer.Ordinal);
        var stages = new HashSet<long>(stageStarts ?? []);
        var bound = new List<Bound>(definitions.Count);
        foreach (var definition in definitions)
        {
            if (definition is null || string.IsNullOrWhiteSpace(definition.Name) || definition.Name.Length > 100 ||
                definition.Name != definition.Name.Trim() || !names.Add(definition.Name))
                throw new ArgumentException("Calculated channel names must be unique, nonempty, and at most 100 characters.");
            if (definition.Version != 1)
                throw new ArgumentException("Unsupported calculated channel formula version.");
            if (definition.Unit?.Length > 32 || !double.IsFinite(definition.Scale) || definition.Scale == 0)
                throw new ArgumentException("Invalid calculated channel unit or scale.");
            var integral = definition.Operation == "Integrate";
            var derivative = definition.Operation == "RateOfChange";
            if (definition.Operation is not ("Add" or "Subtract" or "Multiply" or "Divide" or "Integrate" or "RateOfChange"))
                throw new ArgumentException("Unsupported calculated channel operation.");
            if (integral || derivative)
            {
                if (definition.RightChannel is not null ||
                    definition.MaximumIntervalSeconds is not double max || !double.IsFinite(max) || max <= 0 ||
                    (definition.ResetAtStage && (!integral || stages.Count == 0)))
                    throw new ArgumentException("A time-based calculation requires a positive maximum interval and no right input. Stage resets require integration and stage markers.");
            }
            else if (definition.MaximumIntervalSeconds is not null || definition.ResetAtStage)
                throw new ArgumentException("Interval options apply only to time-based calculations; stage resets apply only to integration.");

            Guid Input(string? name)
            {
                if (name is null || !inputs.TryGetValue(name, out var channel) ||
                    channel.ValueType != ChannelValueType.Numeric)
                    throw new ArgumentException($"'{name}' must identify a recorded numeric channel.");
                return channel.Id;
            }

            var left = Input(definition.LeftChannel);
            var right = integral || derivative ? (Guid?)null : Input(definition.RightChannel);
            // Stable across catalog reopen; include the formula so different calculations cannot share an ID.
            var hash = SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new { source.RecordingId, Version = 1, definition }));
            var id = new Guid(hash.AsSpan(0, 16));
            if (channels.Any(c => c.Id == id) || bound.Any(c => c.Channel.Id == id))
                throw new ArgumentException("Calculated channel identifier collision.");
            bound.Add(new(definition, new ChannelDefinition(id, definition.Name, definition.Unit), left, right));
        }

        // Materialize just the derived numeric columns in original sequence order, not another recording.
        // Use the recording's discontinuity policy as well as the explicit interval limit.
        var discontinuities = bound.Any(b => b.Definition.Operation == "RateOfChange")
            ? RecordingContinuity.Analyze(source, cancellationToken).Discontinuities.Select(d => d.NextSequence).ToHashSet()
            : null;
        var rows = new TelemetrySample[checked((int)source.SampleCount)];
        TelemetrySample? previous = null;
        for (long i = 0; i < source.SampleCount; i++)
        {
            if ((i & 255) == 0) cancellationToken.ThrowIfCancellationRequested();
            var sample = source.Read(i);
            var calculated = new Dictionary<Guid, double?>(bound.Count);
            foreach (var b in bound)
            {
                var a = Finite(sample.GetValue(b.Left));
                double? value;
                if (b.Definition.Operation == "Integrate")
                {
                    var reset = b.Definition.ResetAtStage ? stages.Contains(i) : i == 0;
                    if (reset)
                        value = a.HasValue ? 0 : null;
                    else
                    {
                        var prior = previous is null ? null : Finite(previous.GetValue(b.Left));
                        var accumulated = b.LastValue;
                        var dt = previous is null ? -1 :
                            (double)((decimal)sample.Timestamp.UnixNanoseconds - previous.Timestamp.UnixNanoseconds) / 1e9;
                        // Never bridge missing values, gaps or backwards time. Unknown totals stay unknown until reset.
                        value = a.HasValue && prior.HasValue && accumulated.HasValue && dt >= 0 &&
                            dt <= b.Definition.MaximumIntervalSeconds!.Value
                            ? accumulated.Value + (prior.Value * 0.5 + a.Value * 0.5) * dt * b.Definition.Scale
                            : null;
                    }
                }
                else if (b.Definition.Operation == "RateOfChange")
                {
                    var prior = previous is null ? null : Finite(previous.GetValue(b.Left));
                    var dt = previous is null ? 0 :
                        (double)((decimal)sample.Timestamp.UnixNanoseconds - previous.Timestamp.UnixNanoseconds) / 1e9;
                    value = a.HasValue && prior.HasValue && dt > 0 &&
                        dt <= b.Definition.MaximumIntervalSeconds!.Value && !discontinuities!.Contains(i)
                        ? (a.Value - prior.Value) / dt * b.Definition.Scale
                        : null;
                }
                else
                {
                    var right = Finite(sample.GetValue(b.Right!.Value));
                    value = a.HasValue && right.HasValue ? b.Definition.Operation switch
                    {
                        "Add" => (a.Value + right.Value) * b.Definition.Scale,
                        "Subtract" => (a.Value - right.Value) * b.Definition.Scale,
                        "Multiply" => a.Value * right.Value * b.Definition.Scale,
                        "Divide" when right.Value != 0 => a.Value / right.Value * b.Definition.Scale,
                        _ => null
                    } : null;
                }
                b.LastValue = Finite(value);
                calculated.Add(b.Channel.Id, b.LastValue);
            }
            rows[(int)i] = sample.WithCalculatedValues(calculated);
            previous = sample;
        }
        cancellationToken.ThrowIfCancellationRequested();
        var all = channels.Concat(bound.Select(b => b.Channel)).ToArray();
        return new(new Reader(source.RecordingId, rows), Array.AsReadOnly(all),
            Array.AsReadOnly(definitions.ToArray()));
    }

    private static double? Finite(double? value) => value is double d && double.IsFinite(d) ? d : null;

    private sealed record Bound(CalculatedChannel Definition, ChannelDefinition Channel, Guid Left, Guid? Right)
    {
        public double? LastValue { get; set; }
    }

    // Prebuilt immutable samples share their recorded dictionaries and return in O(1) without scan-time copies.
    private sealed class Reader(Guid recordingId, TelemetrySample[] rows) : IConcurrentTelemetryReader
    {
        public Guid RecordingId => recordingId;
        public long SampleCount => rows.LongLength;
        public TelemetrySample Read(long sequenceNumber)
        {
            if (sequenceNumber < 0 || sequenceNumber >= SampleCount)
                throw new ArgumentOutOfRangeException(nameof(sequenceNumber));
            return rows[(int)sequenceNumber];
        }
    }
}
