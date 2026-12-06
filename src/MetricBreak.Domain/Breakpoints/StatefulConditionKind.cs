using System.Text.Json.Serialization;

namespace MetricBreak.Domain.Breakpoints;

[JsonConverter(typeof(JsonStringEnumConverter<StatefulConditionKind>))]
public enum StatefulConditionKind
{
    None,
    RateOfChange,
    Flatline
}
