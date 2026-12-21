using MetricBreak.SampleGenerator;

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
                    Id: "stage-forensics",
                    Title: "Stage Forensics",
                    Subtitle: "Investigate process disturbances, sensor faults and recording gaps across four synthetic stages.",
                    ActionLabel: "Explore Stage Forensics",
                    DurationLabel: "20–30 minutes · advanced exercise",
                    Breakpoint: null),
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

        app.MapGet("/api/onboarding/stage-forensics/{id}", (string id) =>
        {
            // Only the four curated scenarios are exposed; no user-supplied paths or parameters.
            if (id is not ("frac-clean" or "frac-multiple-faults" or "frac-sensor-faults" or "frac-recording-gaps"))
                return Results.NotFound();
            Scenario scenario = ScenarioCatalog.All().Single(item => item.Id == id);
            return Results.Ok(new { Csv = ScenarioWriter.RenderCsv(scenario), scenario.Preset });
        })
            .WithName("GetStageForensicsSample")
            .WithTags("Onboarding");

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
