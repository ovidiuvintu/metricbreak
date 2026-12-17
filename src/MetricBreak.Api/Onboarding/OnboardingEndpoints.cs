namespace MetricBreak.Api.Onboarding;

internal static class OnboardingEndpoints
{
    public static IEndpointRouteBuilder MapOnboardingEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/onboarding", () => Results.Ok(new OnboardingResponse(
            Version: 1,
            Primary: new OnboardingSample(
                Id: "pump-trip",
                Title: "Pump trip",
                Subtitle: "Watch a hydraulic fracturing stage stop at the exact moment slurry rate falls.",
                ActionLabel: "Watch the pump trip",
                DurationLabel: "3 minutes · guided demo",
                Breakpoint: new OnboardingBreakpoint(
                    Name: "Slurry rate below 50 barrels/minute",
                    Description: "Stops replay when the slurry rate falls below 50 barrels per minute.")),
            Additional: new[]
            {
                new OnboardingSample(
                    Id: "synchronized-freeze",
                    Title: "Synchronized freeze",
                    Subtitle: "See multiple channels stop changing at the same time.",
                    ActionLabel: "Explore synchronized freeze",
                    DurationLabel: "Guided anomaly demo",
                    Breakpoint: null),
                new OnboardingSample(
                    Id: "fracturing-operations",
                    Title: "Long operations log",
                    Subtitle: "Find a short operational event inside a multi-hour recording.",
                    ActionLabel: "Explore the operations log",
                    DurationLabel: "Long-recording demo",
                    Breakpoint: null),
            },
            Actions: new[] { "open-csv", "skip" })))
            .WithName("GetOnboardingCatalog")
            .WithTags("Onboarding")
            .Produces<OnboardingResponse>();

        return app;
    }
}

internal sealed record OnboardingResponse(
    int Version,
    OnboardingSample Primary,
    IReadOnlyList<OnboardingSample> Additional,
    IReadOnlyList<string> Actions);

internal sealed record OnboardingSample(
    string Id,
    string Title,
    string Subtitle,
    string ActionLabel,
    string DurationLabel,
    OnboardingBreakpoint? Breakpoint);

internal sealed record OnboardingBreakpoint(string Name, string Description);
