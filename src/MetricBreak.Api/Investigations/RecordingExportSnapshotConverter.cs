using System.Text.Json;
using System.Text.Json.Serialization;

namespace MetricBreak.Api.Investigations;

/// <summary>
/// Reads saved investigations that omit <see cref="RecordingExportSnapshot.RecordingId"/>.
/// A constructor default of <see cref="Guid.Empty"/> makes OpenAPI schema export fail.
/// </summary>
public sealed class RecordingExportSnapshotConverter : JsonConverter<RecordingExportSnapshot>
{
    public override RecordingExportSnapshot Read(
        ref Utf8JsonReader reader,
        Type typeToConvert,
        JsonSerializerOptions options)
    {
        using var document = JsonDocument.ParseValue(ref reader);
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object)
        {
            throw new JsonException("Recording export must be a JSON object.");
        }

        var recordingId = Guid.Empty;
        if (TryGet(root, "RecordingId", out var id)
            && id.ValueKind == JsonValueKind.String
            && id.TryGetGuid(out var parsed))
        {
            recordingId = parsed;
        }

        TimestampMappingSnapshot? timestampMapping = null;
        if (TryGet(root, "TimestampMapping", out var mapping)
            && mapping.ValueKind is not JsonValueKind.Null and not JsonValueKind.Undefined)
        {
            timestampMapping = mapping.Deserialize<TimestampMappingSnapshot>(options);
        }

        return new RecordingExportSnapshot(
            RequiredString(root, "SourceName"),
            RequiredString(root, "SourceContentHash"),
            RequiredInt64(root, "SourceSizeInBytes"),
            RequiredString(root, "RecordingName"),
            RequiredInt64(root, "SampleCount"),
            recordingId,
            timestampMapping);
    }

    public override void Write(
        Utf8JsonWriter writer,
        RecordingExportSnapshot value,
        JsonSerializerOptions options)
    {
        writer.WriteStartObject();
        WriteString(writer, options, "SourceName", value.SourceName);
        WriteString(writer, options, "SourceContentHash", value.SourceContentHash);
        WriteNumber(writer, options, "SourceSizeInBytes", value.SourceSizeInBytes);
        WriteString(writer, options, "RecordingName", value.RecordingName);
        WriteNumber(writer, options, "SampleCount", value.SampleCount);
        WriteString(writer, options, "RecordingId", value.RecordingId.ToString("D"));
        writer.WritePropertyName(PropertyName(options, "TimestampMapping"));
        if (value.TimestampMapping is null)
        {
            writer.WriteNullValue();
        }
        else
        {
            JsonSerializer.Serialize(writer, value.TimestampMapping, options);
        }

        writer.WriteEndObject();
    }

    private static string RequiredString(JsonElement root, string name)
    {
        if (TryGet(root, name, out var value) && value.ValueKind == JsonValueKind.String)
        {
            return value.GetString()
                ?? throw new JsonException($"Recording export property '{name}' is null.");
        }

        throw new JsonException($"Recording export is missing '{name}'.");
    }

    private static long RequiredInt64(JsonElement root, string name)
    {
        if (TryGet(root, name, out var value) && value.TryGetInt64(out var number))
        {
            return number;
        }

        throw new JsonException($"Recording export is missing '{name}'.");
    }

    private static bool TryGet(JsonElement root, string pascalName, out JsonElement value)
    {
        if (root.TryGetProperty(pascalName, out value))
        {
            return true;
        }

        var camelName = char.ToLowerInvariant(pascalName[0]) + pascalName[1..];
        return root.TryGetProperty(camelName, out value);
    }

    private static void WriteString(
        Utf8JsonWriter writer,
        JsonSerializerOptions options,
        string pascalName,
        string value)
    {
        writer.WriteString(PropertyName(options, pascalName), value);
    }

    private static void WriteNumber(
        Utf8JsonWriter writer,
        JsonSerializerOptions options,
        string pascalName,
        long value)
    {
        writer.WriteNumber(PropertyName(options, pascalName), value);
    }

    private static string PropertyName(JsonSerializerOptions options, string pascalName) =>
        options.PropertyNamingPolicy?.ConvertName(pascalName) ?? pascalName;
}
