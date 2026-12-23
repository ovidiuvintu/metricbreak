namespace MetricBreak.Api.Sessions;

public sealed record ChannelMetadataResponse(
    Guid ChannelId,
    string Name,
    string? Unit)
{
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public MetricBreak.Ingestion.Csv.CsvChannelMapping? SourceMapping { get; init; }
    public string ValueType { get; init; } = "Numeric";
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public MetricBreak.Domain.Calculations.CalculatedChannel? Calculation { get; init; }
}
