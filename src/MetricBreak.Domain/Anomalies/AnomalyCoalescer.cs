namespace MetricBreak.Domain.Anomalies;

/// <summary>Removes duplicate detector emissions without joining distinct adjacent episodes.</summary>
public static class AnomalyCoalescer
{
    public static IReadOnlyList<AnomalySuggestion> Coalesce(IEnumerable<AnomalySuggestion> suggestions)
    {
        ArgumentNullException.ThrowIfNull(suggestions);
        var byIdentity = new Dictionary<string, AnomalySuggestion>(StringComparer.Ordinal);
        foreach (var suggestion in suggestions)
        {
            ArgumentNullException.ThrowIfNull(suggestion);
            if (!byIdentity.TryGetValue(suggestion.Id, out var existing) ||
                suggestion.SeverityScore > existing.SeverityScore ||
                suggestion.SeverityScore == existing.SeverityScore && suggestion.Confidence > existing.Confidence)
                byIdentity[suggestion.Id] = suggestion;
        }
        return byIdentity.Values.ToArray();
    }
}
