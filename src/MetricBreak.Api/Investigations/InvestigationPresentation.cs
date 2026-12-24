namespace MetricBreak.Api.Investigations;

/// <summary>Presentation labels only; never transforms source values, names or rules.</summary>
internal static class InvestigationPresentation
{
    public static bool IsFrac(ExportedInvestigation investigation) =>
        string.Equals(investigation.UiState?.Presentation, "frac", StringComparison.Ordinal);

    public static string Text(ExportedInvestigation investigation, string general, string frac) =>
        IsFrac(investigation) ? frac : general;
}
