using MetricBreak.Api;
using MetricBreak.Api.Endpoints;
using MetricBreak.Api.Investigations;
using MetricBreak.Api.Onboarding;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Security;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Triage;
using MetricBreak.Api.Workspaces;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Ingestion.Csv;
using Microsoft.AspNetCore.Http.Features;
using Scalar.AspNetCore;

// Kestrel's 30 MB default closes the connection once several job logs exceed it.
// The browser then reports that the API is down. Stay above the file budget so an
// over-limit selection can return UploadLimits.Message instead of dropping the connection.
var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(options =>
{
    options.Limits.MaxRequestBodySize = UploadLimits.MaxRequestBytes;
});

builder.Services.Configure<FormOptions>(options =>
{
    options.MultipartBodyLengthLimit = UploadLimits.MaxRequestBytes;
});

builder.Services.AddSingleton<ReplaySessionManager>();
builder.Services.AddHostedService<BrowserSessionReaper>();
builder.Services.AddSingleton<AnomalyScanner>();
builder.Services.AddSingleton<AnomalyScanConcurrencyGate>();
builder.Services.AddSingleton<WorkspaceReset>();
builder.Services.AddSingleton<RecordingCatalogStore>();
builder.Services.AddSingleton<RecordingSampleWindowService>();
builder.Services.AddSingleton<CsvRecordingImporter>();
builder.Services.AddSingleton<CsvCatalogScanner>();
builder.Services.AddSingleton<TriageScanManifestStore>();
builder.Services.AddSingleton<InvestigationOpenService>();
builder.Services.AddSingleton<ProjectLocationSettings>();
builder.Services.AddSingleton<ProjectWorkspaceStore>();
builder.Services.AddSingleton<WorkspaceInvestigationStore>();
builder.Services.AddSingleton<InvestigationBookmarkService>();
builder.Services.AddSingleton<InvestigationExportData>();
builder.Services.AddSingleton<InvestigationBookmarkWorkbookService>();
builder.Services.AddSingleton<InvestigationHtmlReportService>();
builder.Services.AddScoped<CsvSessionImportService>();

builder.Services.AddOpenApi();

var app = builder.Build();

var bundledUiIndex = ResolveBundledUiIndex(app.Environment.WebRootPath);
if (bundledUiIndex is not null)
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
}

app.MapOpenApi();
app.MapScalarApiReference();

_ = app.Services
    .GetRequiredService<ProjectWorkspaceStore>()
    .TryRestoreLastOpenedProject(out _);

app.UseMiddleware<LocalApiOriginMiddleware>();
app.UseMiddleware<WorkspaceResetMiddleware>();
app.UseMiddleware<BrowserSessionLifecycleMiddleware>();

app.MapGet("/api/about", () => ProductBuildInfo.Current)
    .WithName("GetProductBuildInfo")
    .WithTags("About")
    .Produces<ProductBuildInfo>();

app.MapPost(WorkspaceReset.Route, (ResetWorkspaceRequest request, WorkspaceReset workspace) =>
{
    if (request.Confirmation != WorkspaceReset.Confirmation)
        return Results.BadRequest(new { ErrorCode = "ConfirmationRequired", Error = "Type DELETE to confirm." });

    var failures = workspace.DeleteLocalData();
    return failures.Count == 0
        ? Results.NoContent()
        : Results.Json(new
        {
            ErrorCode = "WorkspaceResetIncomplete",
            Error = "Some workspace data could not be deleted. " + string.Join(" ", failures),
        }, statusCode: StatusCodes.Status500InternalServerError);
})
.WithName("ResetWorkspace")
.WithTags("Workspace")
.Produces(StatusCodes.Status204NoContent)
.Produces(StatusCodes.Status400BadRequest)
.Produces(StatusCodes.Status409Conflict)
.Produces(StatusCodes.Status500InternalServerError);

app.MapProjectEndpoints();
app.MapOnboardingEndpoints();
app.MapRecordingEndpoints();
app.MapTriageEndpoints();
app.MapSessionEndpoints();
app.MapReplayEndpoints();
app.MapInvestigationEndpoints();
app.MapBreakpointEndpoints();
app.MapChannelEndpoints();

if (bundledUiIndex is not null)
{
    app.MapFallback(async context =>
    {
        if (IsApiPath(context.Request.Path) || HasFileExtension(context.Request.Path))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }

        context.Response.ContentType = "text/html; charset=utf-8";
        await context.Response.SendFileAsync(bundledUiIndex);
    });
}

app.Run();

static string? ResolveBundledUiIndex(string? webRootPath)
{
    if (string.IsNullOrWhiteSpace(webRootPath))
    {
        return null;
    }

    var indexPath = Path.Combine(webRootPath, "index.html");
    return File.Exists(indexPath) ? indexPath : null;
}

static bool IsApiPath(PathString path)
{
    return path.StartsWithSegments("/api");
}

static bool HasFileExtension(PathString path)
{
    var value = path.Value;
    return !string.IsNullOrEmpty(value) && Path.HasExtension(value);
}

public partial class Program { }

