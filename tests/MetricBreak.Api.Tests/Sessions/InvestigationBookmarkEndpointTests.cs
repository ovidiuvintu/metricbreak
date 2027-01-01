using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using ClosedXML.Excel;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Validation;
using MetricBreak.Api.Investigations;
using MetricBreak.Api.Workspaces;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;
using Microsoft.Extensions.DependencyInjection;
using Chart = DocumentFormat.OpenXml.Drawing.Charts;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class InvestigationBookmarkEndpointTests
{
    private const string _csvContent =
        "Timestamp,Pressure,Rate\n" +
        "2026-11-08T10:00:00Z,8500,40\n" +
        "2026-11-08T10:00:00Z,8700,42\n" +
        "2026-11-08T10:00:01Z,9500,45\n";

    [Fact]
    public async Task CreateListUpdateDelete_PersistsThroughRevision()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = CreateRootPath();

        try
        {
        var (projectId, investigationId) =
            await ExportInvestigationAsync(client, rootPath, _csvContent);

        using (var listResponse = await client.GetAsync(
                   $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}"))
        {
            Assert.Equal(HttpStatusCode.OK, listResponse.StatusCode);

            using var json = await ReadJsonAsync(listResponse);
            Assert.Empty(
                json.RootElement.GetProperty("bookmarks").EnumerateArray().ToArray());
        }

        Guid bookmarkId;

        using (var createResponse = await client.PostAsJsonAsync(
                   $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
                   new
                   {
                       sampleSequence = 1,
                       timestampNanoseconds = 42L,
                       title = "Duplicate timestamp row",
                       annotation = "Second sample shares clock value.",
                   }))
        {
            Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);

            using var json = await ReadJsonAsync(createResponse);
            bookmarkId = json.RootElement.GetProperty("bookmarkId").GetGuid();
            Assert.Equal(1, json.RootElement.GetProperty("sampleSequence").GetInt64());
            Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-08T10:00:00Z")).UnixNanoseconds,
                json.RootElement.GetProperty("timestampNanoseconds").GetInt64());
        }

        using (var updateResponse = await client.PutAsJsonAsync(
                   $"/api/investigations/{investigationId}/bookmarks/{bookmarkId}?projectId={projectId}",
                   new
                   {
                       title = "Updated title",
                       annotation = "Edited annotation",
                   }))
        {
            Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);
        }

        using (var listAfterUpdate = await client.GetAsync(
                   $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}"))
        {
            using var json = await ReadJsonAsync(listAfterUpdate);

            var bookmark = Assert.Single(
                json.RootElement.GetProperty("bookmarks").EnumerateArray());

            Assert.Equal("Updated title", bookmark.GetProperty("title").GetString());
            Assert.Equal(
                "Edited annotation",
                bookmark.GetProperty("annotation").GetString());
        }

        using (var deleteResponse = await client.DeleteAsync(
                   $"/api/investigations/{investigationId}/bookmarks/{bookmarkId}?projectId={projectId}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, deleteResponse.StatusCode);
        }

        using var listAfterDelete = await client.GetAsync(
            $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}");

        using (var emptyJson = await ReadJsonAsync(listAfterDelete))
        {
            Assert.Empty(
                emptyJson.RootElement.GetProperty("bookmarks").EnumerateArray().ToArray());
        }
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task MultipleBookmarksAtSameSequence_AreSortedDeterministically()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = CreateRootPath();

        try
        {
        var (projectId, investigationId) =
            await ExportInvestigationAsync(client, rootPath, _csvContent);

        await client.PostAsJsonAsync(
            $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
            new
            {
                sampleSequence = 0,
                timestampNanoseconds = 1L,
                title = "First",
            });

        await client.PostAsJsonAsync(
            $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
            new
            {
                sampleSequence = 0,
                timestampNanoseconds = 1L,
                title = "Second",
            });

        using var listResponse = await client.GetAsync(
            $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}");

        using var json = await ReadJsonAsync(listResponse);

        var titles = json.RootElement
            .GetProperty("bookmarks")
            .EnumerateArray()
            .Select(item => item.GetProperty("title").GetString())
            .ToArray();

        Assert.Equal(new[] { "First", "Second" }, titles);
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task BookmarkChanges_IsolateInvestigations()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = CreateRootPath();

        try
        {
        var (projectId, firstInvestigationId) =
            await ExportInvestigationAsync(client, rootPath, _csvContent);

        Guid secondInvestigationId;

        using (var secondExport = await client.PostAsync(
                   $"/api/sessions/{await CreateSessionAsync(client)}/export?projectId={projectId}",
                   content: null))
        {
            using var exportJson = await ReadJsonAsync(secondExport);
            secondInvestigationId = exportJson.RootElement.GetProperty("investigationId").GetGuid();
        }

        await client.PostAsJsonAsync(
            $"/api/investigations/{firstInvestigationId}/bookmarks?projectId={projectId}",
            new
            {
                sampleSequence = 0,
                timestampNanoseconds = 0L,
                title = "Only on first",
            });

        using var secondList = await client.GetAsync(
            $"/api/investigations/{secondInvestigationId}/bookmarks?projectId={projectId}");

        using var secondListJson = await ReadJsonAsync(secondList);
        Assert.Empty(
            secondListJson.RootElement.GetProperty("bookmarks").EnumerateArray().ToArray());
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task InvalidSampleSequence_ReturnsBadRequest()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = CreateRootPath();

        try
        {
        var (projectId, investigationId) =
            await ExportInvestigationAsync(client, rootPath, _csvContent);

        using var response = await client.PostAsJsonAsync(
            $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
            new
            {
                sampleSequence = 99,
                timestampNanoseconds = 0L,
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task ImportInvestigation_PreservesBookmarks()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = CreateRootPath();

        try
        {
        var (projectId, investigationId) =
            await ExportInvestigationAsync(client, rootPath, _csvContent);

        await client.PostAsJsonAsync(
            $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
            new
            {
                sampleSequence = 2,
                timestampNanoseconds = 5L,
                title = "End of run",
            });

        using var importResponse = await client.PostAsync(
            "/api/sessions/import",
            CreateImportContent(projectId, investigationId, _csvContent, "recording.csv"));

        Assert.Equal(HttpStatusCode.Created, importResponse.StatusCode);

        using var listResponse = await client.GetAsync(
            $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}");

        using var json = await ReadJsonAsync(listResponse);

        var bookmark = Assert.Single(
            json.RootElement.GetProperty("bookmarks").EnumerateArray());

        Assert.Equal("End of run", bookmark.GetProperty("title").GetString());
        Assert.Equal(2, bookmark.GetProperty("sampleSequence").GetInt64());
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task Create_PersistsChartWindowAndKeepsItWhenTheTitleChanges()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();

        try
        {
            var (projectId, investigationId) =
                await ExportInvestigationAsync(client, rootPath, _csvContent);

            Guid bookmarkId;
            using (var createResponse = await client.PostAsJsonAsync(
                       $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
                       new
                       {
                           sampleSequence = 1,
                           timestampNanoseconds = 42L,
                           title = "Zoomed pressure",
                           chart = new
                           {
                               windowStart = 0,
                               windowCount = 3,
                               channelNames = new[] { "Pressure", "Rate" },
                               rightAxisNames = new[] { "Pressure" },
                               axisPins = new[]
                               {
                                   new { channelName = "Pressure", side = "right" },
                               },
                           },
                       }))
            {
                Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
                using var json = await ReadJsonAsync(createResponse);
                bookmarkId = json.RootElement.GetProperty("bookmarkId").GetGuid();
                var chart = json.RootElement.GetProperty("chart");
                Assert.Equal(0, chart.GetProperty("windowStart").GetInt64());
                Assert.Equal(3, chart.GetProperty("windowCount").GetInt32());
                Assert.Equal("Pressure", chart.GetProperty("channelNames")[0].GetString());
                Assert.Equal("right", chart.GetProperty("axisPins")[0].GetProperty("side").GetString());
            }

            using (var updateResponse = await client.PutAsJsonAsync(
                       $"/api/investigations/{investigationId}/bookmarks/{bookmarkId}?projectId={projectId}",
                       new { title = "Renamed", annotation = "kept the chart" }))
            {
                Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);
                using var json = await ReadJsonAsync(updateResponse);
                Assert.Equal(3, json.RootElement.GetProperty("chart").GetProperty("windowCount").GetInt32());
            }

            using (var invalid = await client.PostAsJsonAsync(
                       $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
                       new
                       {
                           sampleSequence = 1,
                           timestampNanoseconds = 42L,
                           title = "Bad window",
                           chart = new
                           {
                               windowStart = 50,
                               windowCount = 2,
                               channelNames = new[] { "Pressure" },
                           },
                       }))
            {
                Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            }
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task Export_WritesAuditSummaryAndOneSheetPerBookmarkUsingTheSavedWindow()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = CreateRootPath();

        try
        {
            var (projectId, investigationId) =
                await ExportInvestigationAsync(client, rootPath, _csvContent);
            var query =
                $"/api/investigations/{investigationId}/bookmarks.xlsx?projectId={projectId}";

            using (var empty = await client.GetAsync(query))
            {
                Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
                using var json = await ReadJsonAsync(empty);
                Assert.Equal("NoBookmarks", json.RootElement.GetProperty("errorCode").GetString());
            }

            var bookmarkTime = TelemetryTimestamp.FromDateTimeOffset(
                DateTimeOffset.Parse("2026-11-08T10:00:00Z"));

            using (var created = await client.PostAsJsonAsync(
                       $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
                       new
                       {
                           sampleSequence = 1,
                           timestampNanoseconds = bookmarkTime.UnixNanoseconds,
                           title = "Pressure: window",
                           annotation = "Only the saved window.",
                           chart = new
                           {
                               windowStart = 0,
                               windowCount = 2,
                               channelNames = new[] { "Pressure" },
                           },
                       }))
            {
                Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            }

            using (var created = await client.PostAsJsonAsync(
                       $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
                       new
                       {
                           sampleSequence = 2,
                           timestampNanoseconds = bookmarkTime.UnixNanoseconds + 1_000_000_000L,
                           title = "Whole span",
                           annotation = "No saved window.",
                       }))
            {
                Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            }

            using var response = await client.GetAsync(query);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal(
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                response.Content.Headers.ContentType?.MediaType);
            Assert.EndsWith(
                "bookmarks.xlsx",
                response.Content.Headers.ContentDisposition?.FileNameStar
                    ?? response.Content.Headers.ContentDisposition?.FileName?.Trim('"'));

            var bytes = await response.Content.ReadAsByteArrayAsync();
            using var stream = new MemoryStream(bytes);
            using var workbook = new XLWorkbook(stream);

            Assert.Equal(3, workbook.Worksheets.Count);
            var summary = workbook.Worksheet(1);
            Assert.Equal("Audit Summary", summary.Name);
            Assert.Equal("OBSERVATIONS LOGGED — VERIFY", summary.Cell(2, 1).GetString());
            var windowSheet = workbook.Worksheet(2);
            var spanSheet = workbook.Worksheet(3);
            Assert.Equal("Pressure window", windowSheet.Name);
            Assert.Equal("Whole span", spanSheet.Name);

            Assert.Equal("Title", windowSheet.Cell(1, 1).GetString());
            Assert.Equal("Pressure: window", windowSheet.Cell(1, 2).GetString());
            Assert.Equal("Only the saved window.", windowSheet.Cell(2, 2).GetString());
            Assert.Equal(1, windowSheet.Cell(3, 2).GetDouble());
            Assert.Equal("2026-11-08 10:00:00.000 UTC", windowSheet.Cell(4, 2).GetString());

            Assert.Equal("Sample", windowSheet.Cell(6, 1).GetString());
            Assert.Equal("Timestamp", windowSheet.Cell(6, 2).GetString());
            Assert.Equal("Time", windowSheet.Cell(6, 3).GetString());
            Assert.Equal("Pressure", windowSheet.Cell(6, 4).GetString());
            Assert.Equal(4, windowSheet.LastColumnUsed()!.ColumnNumber());
            Assert.Equal(8, windowSheet.LastRowUsed()!.RowNumber());

            Assert.Equal(0, windowSheet.Cell(7, 1).GetDouble());
            Assert.Equal(8500, windowSheet.Cell(7, 4).GetDouble());
            Assert.Equal(1, windowSheet.Cell(8, 1).GetDouble());
            Assert.Equal(8700, windowSheet.Cell(8, 4).GetDouble());
            Assert.False(windowSheet.Cell(7, 1).Style.Font.Bold);
            Assert.True(windowSheet.Cell(8, 1).Style.Font.Bold);
            Assert.Equal(XLDataType.Text, windowSheet.Cell(7, 2).DataType);
            Assert.Equal(
                windowSheet.Cell(7, 2).GetString(),
                windowSheet.Cell(8, 2).GetString());
            Assert.Equal("2026-11-08 10:00:00.000 UTC", windowSheet.Cell(7, 3).GetString());

            Assert.Equal("No saved window.", spanSheet.Cell(2, 2).GetString());
            Assert.Equal("Pressure", spanSheet.Cell(6, 4).GetString());
            Assert.Equal("Rate", spanSheet.Cell(6, 5).GetString());
            Assert.Equal(9, spanSheet.LastRowUsed()!.RowNumber());
            Assert.Equal(8500, spanSheet.Cell(7, 4).GetDouble());
            Assert.Equal(40, spanSheet.Cell(7, 5).GetDouble());
            Assert.Equal(9500, spanSheet.Cell(9, 4).GetDouble());
            Assert.Equal(45, spanSheet.Cell(9, 5).GetDouble());
            Assert.True(spanSheet.Cell(9, 1).Style.Font.Bold);
            Assert.Equal("2026-11-08 10:00:01.000 UTC", spanSheet.Cell(9, 3).GetString());
            Assert.NotEqual(
                windowSheet.Cell(7, 2).GetString(),
                spanSheet.Cell(9, 2).GetString());

            using var package = SpreadsheetDocument.Open(new MemoryStream(bytes), false);
            AssertInternalLinks(package, "Audit Summary", "Pressure window", "Whole span");
            AssertInternalLinks(package, "Pressure window", "Audit Summary");
            var formulas = ChartFormulas(package, "Pressure window");
            Assert.Contains(formulas, formula => formula.Contains("$D$7:$D$8", StringComparison.Ordinal));
            Assert.DoesNotContain(formulas, formula => formula.Contains("$E$", StringComparison.Ordinal));

            var spanFormulas = ChartFormulas(package, "Whole span");
            Assert.Contains(spanFormulas, formula => formula.Contains("$D$7:$D$9", StringComparison.Ordinal));
            Assert.Contains(spanFormulas, formula => formula.Contains("$E$7:$E$9", StringComparison.Ordinal));
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task ExportWorkbook_BreaksChartsAtRecordingBoundaries()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();
        try
        {
            var rows = Enumerable.Range(0, 30).Select(index =>
                $"{DateTimeOffset.UnixEpoch.AddSeconds(index + (index >= 15 ? 10 : 0)):O},{index}");
            var (projectId, investigationId) = await ExportInvestigationAsync(client, rootPath,
                "Timestamp,Pressure\n" + string.Join("\n", rows));
            using var created = await client.PostAsJsonAsync(
                $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
                new { sampleSequence = 15, timestampNanoseconds = 25_000_000_000L, title = "Gap", chart = new { windowStart = 10, windowCount = 20, channelNames = new[] { "Pressure" } } });
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            using var response = await client.GetAsync($"/api/investigations/{investigationId}/bookmarks.xlsx?projectId={projectId}");
            response.EnsureSuccessStatusCode();
            var bytes = await response.Content.ReadAsByteArrayAsync();
            using var workbook = new XLWorkbook(new MemoryStream(bytes));
            var sheet = workbook.Worksheet("Gap");
            Assert.Equal(14, sheet.Cell(11, 1).GetDouble());
            Assert.True(sheet.Cell(12, 1).IsEmpty());
            Assert.True(sheet.Cell(12, 4).IsEmpty());
            Assert.Equal(15, sheet.Cell(13, 1).GetDouble());
            Assert.Equal(15, sheet.Cell(13, 4).GetDouble());
            Assert.True(sheet.Row(13).Style.Font.Bold);
            using var package = SpreadsheetDocument.Open(new MemoryStream(bytes), false);
            var formulas = ChartFormulas(package, "Gap");
            Assert.Contains(formulas, formula => formula.Contains("$D$7:$D$27", StringComparison.Ordinal));
            var chartSpace = package.WorkbookPart!.WorksheetParts.Single(part => part.DrawingsPart is not null).DrawingsPart!.ChartParts.Single().ChartSpace!;
            Assert.Equal(Chart.DisplayBlanksAsValues.Gap, chartSpace.Descendants<Chart.DisplayBlanksAs>().Single().Val!.Value);
            var layout = Assert.Single(chartSpace.Descendants<Chart.ManualLayout>());
            Assert.Equal(Chart.LayoutTargetValues.Inner, layout.GetFirstChild<Chart.LayoutTarget>()!.Val!.Value);
            Assert.Equal(0.12, layout.GetFirstChild<Chart.Top>()!.Val!.Value);
            Assert.Equal(0.60, layout.GetFirstChild<Chart.Height>()!.Val!.Value);
            var legend = Assert.Single(chartSpace.Descendants<Chart.Legend>());
            Assert.Equal(Chart.LegendPositionValues.Bottom, legend.LegendPosition!.Val!.Value);
            Assert.False(legend.GetFirstChild<Chart.Overlay>()!.Val!.Value);
            var axis = chartSpace.Descendants<Chart.ValueAxis>()
                .Single(item => item.AxisPosition?.Val?.Value == Chart.AxisPositionValues.Bottom);
            Assert.Equal(10, axis.Scaling!.GetFirstChild<Chart.MinAxisValue>()!.Val!.Value);
            Assert.Equal(30, axis.Scaling!.GetFirstChild<Chart.MaxAxisValue>()!.Val!.Value);
            Assert.Equal("Bookmark at sample 15", chartSpace.GetFirstChild<Chart.Chart>()!.GetFirstChild<Chart.Title>()!.InnerText);
            Assert.Equal("Gap", sheet.Cell(1, 2).GetString());
            using var report = await client.GetAsync($"/api/investigations/{investigationId}/report.html?projectId={projectId}");
            report.EnsureSuccessStatusCode();
            var html = await report.Content.ReadAsStringAsync();
            var paths = System.Text.RegularExpressions.Regex.Matches(html, "<path d=\"([^\"]*)\" fill=\"none\" stroke=\"#[0-9a-fA-F]+\" stroke-width=\"2\"");
            Assert.Contains(paths.Cast<System.Text.RegularExpressions.Match>(), match => match.Groups[1].Value.Count(ch => ch == 'M') > 1);
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task ExportHtml_EmbedsHitChartAndEscapesInvestigationNotes()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();
        try
        {
            var (projectId, _) = await ExportInvestigationAsync(client, rootPath, _csvContent);
            var sessionId = await CreateSessionAsync(client);
            using var export = await client.PostAsJsonAsync(
                $"/api/sessions/{sessionId}/export?projectId={projectId}",
                new
                {
                    name = "Pump trip investigation",
                    description = "Pressure fell.\n<script>alert(1)</script>",
                    breakpointHit = new { sequenceNumber = 2, label = "Pressure > 9000" },
                    bookmarks = new[]
                    {
                        new
                        {
                            bookmarkId = Guid.NewGuid(),
                            sampleSequence = 2,
                            timestampNanoseconds = TelemetryTimestamp.FromDateTimeOffset(
                                DateTimeOffset.Parse("2026-11-08T10:00:01Z")).UnixNanoseconds,
                            title = "Pump trip",
                            annotation = "<img src=x onerror=alert(1)>",
                            chart = new { windowStart = 1, windowCount = 2, channelNames = new[] { "Pressure" } },
                        },
                    },
                });
            Assert.True(export.IsSuccessStatusCode);
            using var exported = await ReadJsonAsync(export);
            var reportId = exported.RootElement.GetProperty("investigationId").GetGuid();

            using var response = await client.GetAsync(
                $"/api/investigations/{reportId}/report.html?projectId={projectId}");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);
            Assert.Equal("attachment", response.Content.Headers.ContentDisposition?.DispositionType);
            Assert.Equal("Pump trip investigation.html", response.Content.Headers.ContentDisposition?.FileNameStar);

            var html = await response.Content.ReadAsStringAsync();
            Assert.Contains("<h1>Pump trip investigation</h1>", html);
            Assert.Contains("Executive QA/QC scorecard", html);
            Assert.Contains("EXCEPTION FLAGGED", html);
            Assert.Contains("REVIEW REQUIRED", html);
            Assert.Contains("Findings summary", html);
            Assert.Contains("href=\"#primary-evidence\"", html);
            Assert.Contains("href=\"#bookmark-", html);
            Assert.Contains("1 saved hit", html);
            Assert.Contains("1 bookmark", html);
            Assert.True(html.IndexOf("Findings summary", StringComparison.Ordinal) < html.IndexOf("<svg", StringComparison.Ordinal));
            Assert.Contains("<h2>Breakpoint hit</h2>", html);
            Assert.Contains("Pressure &gt; 9000", html);
            Assert.Contains("Saved breakpoint definition unavailable.", html);
            Assert.Contains("Sample 2", html);
            Assert.Contains("2026-11-08 10:00:01.000 UTC", html);
            Assert.Contains("<svg", html);
            Assert.Contains("stroke-dasharray=\"5 4\"", html);
            Assert.Contains("Pressure · left axis", html);
            Assert.DoesNotContain("Rate ·", html);
            Assert.Contains("<h3>Pump trip</h3>", html);
            Assert.Contains("Pressure fell.\n&lt;script&gt;alert(1)&lt;/script&gt;", html);
            Assert.Contains("&lt;img src=x onerror=alert(1)&gt;", html);
            Assert.DoesNotContain("<script", html);
            Assert.DoesNotContain("<img", html);
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData("And")]
    [InlineData("Or")]
    public async Task ExportHtml_DisplaysThePinnedHitsSavedBreakpointDefinition(string? logic)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();
        try
        {
        var (projectId, _) = await ExportInvestigationAsync(client, rootPath, _csvContent);
        var sessionId = await CreateSessionAsync(client);
        Assert.True(factory.SessionManager.TryExportInvestigation(sessionId, null, out var investigation));
        Assert.NotNull(investigation);

        var hold = new StatefulBreakpointOptions(MinHoldSamples: 4, MinHoldSeconds: 2.5);
        var pinned = logic is null
            ? new BreakpointExportSnapshot(Guid.NewGuid(), "Pressure", "GreaterThan", 9000, true, Stateful: hold)
            : new BreakpointExportSnapshot(Guid.NewGuid(), "", logic, 0, true, Conditions:
            [
                new("Pressure", "GreaterThan", 9000, Stateful: hold),
                new("Rate", "LessThan", -125, Stateful: new(StatefulConditionKind.RateOfChange, LookbackSamples: 5)),
                new("Rate", "GreaterThan", 10, Stateful: new(StatefulConditionKind.RateOfChange, UseAbsoluteRate: true)),
                new("Pressure", "Equal", 0, Stateful: new(StatefulConditionKind.Flatline,
                    FlatlineTolerance: 0.25, IgnoreZeroValues: false, MinWindowSamples: 12)),
                new("Mode", "NotEqual", 0, Value: "<idle>"),
            ]);
        var unrelated = new BreakpointExportSnapshot(Guid.NewGuid(), "Unrelated", "LessThan", 290, true);
        var store = factory.Services.GetRequiredService<ProjectWorkspaceStore>();
        Assert.True(store.TrySaveInvestigation(projectId, investigation with
        {
            Breakpoints = [unrelated, pinned],
            Session = investigation.Session with { BreakpointHit = new(2, pinned.BreakpointId, null) },
        }, out _, out var saveError), saveError?.Message);

        using var response = await client.GetAsync($"/api/investigations/{investigation.InvestigationId}/report.html?projectId={projectId}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync();
        Assert.Contains("<h3>Saved breakpoint definition</h3>", html);
        Assert.Contains("Pressure &gt; 9000", html);
        Assert.Contains("Minimum hold: 2.5 seconds", html);
        Assert.Contains("Minimum hold samples: 4", html);
        Assert.Contains("Measured exception duration</p><strong>Not established</strong>", html);
        Assert.DoesNotContain("Unrelated", html);

        if (logic is not null)
        {
            Assert.Contains($"Composite {logic.ToUpperInvariant()}", html);
            Assert.Contains("Rate signed rate of change &lt; -125 per second", html);
            Assert.Contains("Lookback samples: 5", html);
            Assert.Contains("Rate absolute rate of change &gt; 10 per second", html);
            Assert.Contains("Pressure flatline", html);
            Assert.Contains("Tolerance: 0.25", html);
            Assert.Contains("Minimum window samples: 12", html);
            Assert.Contains("Ignore zero values: No", html);
            Assert.Contains("Mode != &lt;idle&gt;", html);
            Assert.DoesNotContain("<idle>", html);
        }
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task ExportHtml_UsesReplayPositionWhenThereIsNoSavedHitOrBookmark()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();
        try
        {
        var (projectId, reportId) = await ExportInvestigationAsync(client, rootPath, _csvContent);

        using var response = await client.GetAsync($"/api/investigations/{reportId}/report.html?projectId={projectId}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync();
        Assert.Contains("<h2>Replay position</h2>", html);
        Assert.Contains("NO SAVED EXCEPTIONS FLAGGED", html);
        Assert.Contains("not a pass or proof of compliance", html);
        Assert.Contains("No breakpoint hit or bookmark was saved", html);
        Assert.DoesNotContain("Peak treating pressure", html);
        Assert.Contains("Sample 0", html);
        Assert.Contains("<svg", html);
        Assert.DoesNotContain("<h2>Breakpoint hit</h2>", html);
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task ExportHtml_ExecutiveTreatmentScorecardUsesWholeRecordingAndSavedEvidence()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();
        try
        {
            var (projectId, _) = await ExportInvestigationAsync(client, rootPath, _csvContent);
            var epoch = DateTimeOffset.Parse("2026-11-08T10:00:00Z");
            var rows = Enumerable.Range(0, 401).Select(i =>
                $"{epoch.AddSeconds(i):O},{(i == 400 ? 9800 : 8100)},{(i is >= 10 and < 20 ? 40 : 82)},{100 + i * 2},{500 + i * 3},{2000 + i * 100}");
            var csv = "Well Name,Falcon 61H\nAPI,42-999-00061\n\n" +
                "Timestamp,Treating_Pressure_psi,Slurry_Rate_bpm,Cumulative_Clean_Volume_bbl,Cumulative_Slurry_Volume_bbl,Cumulative_Proppant_lb\n" +
                ",[psi],[bbl/min],[bbl],[bbl],[lb]\n" + string.Join("\n", rows);
            var sessionId = await CreateSessionAsync(client, csv);
            Assert.True(factory.SessionManager.TryExportInvestigation(sessionId, null, out var investigation));
            Assert.NotNull(investigation);
            var rule = new BreakpointExportSnapshot(Guid.NewGuid(), "Slurry_Rate_bpm", "LessThan", 50, true);
            var bookmarkId = Guid.NewGuid();
            var bookmark = new InvestigationBookmarkSnapshot(bookmarkId, 300,
                TelemetryTimestamp.FromDateTimeOffset(epoch.AddSeconds(300)).UnixNanoseconds,
                "Check <vendor>", "Review delivery records.", epoch, epoch);
            var store = factory.Services.GetRequiredService<ProjectWorkspaceStore>();
            Assert.True(store.TrySaveInvestigation(projectId, investigation with
            {
                Breakpoints = [rule],
                Bookmarks = [bookmark],
                Session = investigation.Session with { BreakpointHit = new(10, rule.BreakpointId, "Pump interruption") },
                UiState = new InvestigationUiStateSnapshot([], [], null, ["Treating_Pressure_psi", "Slurry_Rate_bpm"], Presentation: "frac"),
            }, out _, out var error), error?.Message);

            using var response = await client.GetAsync($"/api/investigations/{investigation.InvestigationId}/report.html?projectId={projectId}");
            response.EnsureSuccessStatusCode();
            var html = await response.Content.ReadAsStringAsync();
            var summary = html[..html.IndexOf("<section id=\"primary-evidence\">", StringComparison.Ordinal)];
            Assert.Contains("EXCEPTION FLAGGED", summary);
            Assert.Contains("Falcon 61H", summary);
            Assert.Contains("42-999-00061", summary);
            Assert.Contains("Peak treating pressure</p><strong>9800 psi</strong>", summary);
            Assert.Contains("Peak slurry rate</p><strong>82 bbl/min</strong>", summary);
            Assert.Contains("Recorded clean fluid volume</p><strong>800 bbl</strong>", summary);
            Assert.Contains("Recorded slurry volume</p><strong>1200 bbl</strong>", summary);
            Assert.Contains("Recorded proppant mass</p><strong>40000 lb</strong>", summary);
            Assert.Contains("Treatment recorded span</p><strong>400 s</strong>", summary);
            Assert.Contains("Measured exception duration</p><strong>10 s</strong>", summary);
            Assert.Contains("Total saved findings</p><strong>2</strong>", summary);
            Assert.Contains("Minimum 40 bbl/min", summary);
            Assert.Contains("#10", summary);
            Assert.Contains("#300", summary);
            Assert.Contains("Check &lt;vendor&gt;", summary);
            Assert.Contains("Review delivery records.", summary);
            Assert.Contains($"href=\"#bookmark-{bookmarkId:N}\"", summary);
            Assert.Contains($"id=\"bookmark-{bookmarkId:N}\"", html);
            Assert.DoesNotContain("<svg", summary);
            Assert.Contains("<svg", html);
            Assert.Contains("break-before:page", html);
            Assert.Contains("not a pass or proof of compliance", summary);
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ExportWorkbook_ExecutiveTreatmentScorecardSupportsHitOnlyAndMixedEvidence(bool withBookmark)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();
        try
        {
            var (projectId, _) = await ExportInvestigationAsync(client, rootPath, _csvContent);
            var epoch = DateTimeOffset.Parse("2026-11-08T10:00:00Z");
            var rows = Enumerable.Range(0, 401).Select(i =>
                $"{epoch.AddSeconds(i):O},{(i == 400 ? 9800 : 8100)},{(i is >= 10 and < 20 ? 40 : 82)},{100 + i * 2},{500 + i * 3},{2000 + i * 100}");
            var csv = "Well Name,Falcon 61H\nAPI,42-999-00061\n\n" +
                "Timestamp,Treating_Pressure_psi,Slurry_Rate_bpm,Cumulative_Clean_Volume_bbl,Cumulative_Slurry_Volume_bbl,Cumulative_Proppant_lb\n" +
                ",[psi],[bbl/min],[bbl],[bbl],[lb]\n" + string.Join("\n", rows);
            var sessionId = await CreateSessionAsync(client, csv);
            Assert.True(factory.SessionManager.TryExportInvestigation(sessionId, null, out var investigation));
            Assert.NotNull(investigation);
            var rule = new BreakpointExportSnapshot(Guid.NewGuid(), "Slurry_Rate_bpm", "LessThan", 50, true);
            var bookmarkId = Guid.NewGuid();
            var bookmark = new InvestigationBookmarkSnapshot(bookmarkId, 300,
                TelemetryTimestamp.FromDateTimeOffset(epoch.AddSeconds(300)).UnixNanoseconds,
                "History", "=1+1", epoch, epoch, new BookmarkChartSnapshot(0, 20, ["Treating_Pressure_psi"]));
            var store = factory.Services.GetRequiredService<ProjectWorkspaceStore>();
            Assert.True(store.TrySaveInvestigation(projectId, investigation with
            {
                Breakpoints = [rule],
                Bookmarks = withBookmark ? [bookmark] : [],
                Session = investigation.Session with { BreakpointHit = new(10, rule.BreakpointId, "Pump interruption") },
                UiState = new InvestigationUiStateSnapshot([], [], null, ["Treating_Pressure_psi"], ["Slurry_Rate_bpm"], Presentation: "frac"),
            }, out _, out var error), error?.Message);

            using var response = await client.GetAsync($"/api/investigations/{investigation.InvestigationId}/bookmarks.xlsx?projectId={projectId}");
            response.EnsureSuccessStatusCode();
            var bytes = await response.Content.ReadAsByteArrayAsync();
            using var workbook = new XLWorkbook(new MemoryStream(bytes));
            var audit = workbook.Worksheet(1);
            Assert.Equal("Audit Summary", audit.Name);
            Assert.Equal("EXCEPTION FLAGGED — REVIEW REQUIRED", audit.Cell(2, 1).GetString());
            Assert.Equal(withBookmark ? 3 : 2, workbook.Worksheets.Count);

            void CheckMetric(string label, double value, string? unit = null)
            {
                var row = audit.CellsUsed().Single(cell => cell.GetString() == label).Address.RowNumber;
                Assert.Equal(value, audit.Cell(row, 3).GetDouble());
                if (unit is not null) Assert.Equal(unit, audit.Cell(row, 4).GetString());
            }
            CheckMetric("Peak treating pressure", 9800, "psi");
            CheckMetric("Peak slurry rate", 82, "bbl/min");
            CheckMetric("Recorded clean fluid volume", 800, "bbl");
            CheckMetric("Recorded slurry volume", 1200, "bbl");
            CheckMetric("Recorded proppant mass", 40000, "lb");
            CheckMetric("Measured exception duration", 10, "s");
            CheckMetric("Total saved findings", withBookmark ? 2 : 1);

            var hitRow = audit.CellsUsed().Single(cell => cell.GetString() == "Breakpoint hit" && cell.Address.ColumnNumber == 1).Address.RowNumber;
            Assert.Equal(10, audit.Cell(hitRow, 2).GetDouble());
            Assert.Contains("Minimum 40 bbl/min", audit.Cell(hitRow, 6).GetString());
            var hit = workbook.Worksheet(2);
            Assert.Equal("Breakpoint hit", hit.Name);
            Assert.Equal(10, hit.Cell(3, 2).GetDouble());
            Assert.Contains("Slurry_Rate_bpm < 50", hit.Cell(1, 5).GetString());
            Assert.Equal("Slurry_Rate_bpm (bbl/min)", hit.Cell(6, 5).GetString());
            Assert.True(hit.Cell(17, 1).Style.Font.Bold);

            using var package = SpreadsheetDocument.Open(new MemoryStream(bytes), false);
            AssertInternalLinks(package, "Audit Summary", withBookmark ? ["Breakpoint hit", "History 2"] : ["Breakpoint hit"]);
            AssertInternalLinks(package, "Breakpoint hit", "Audit Summary");
            Assert.NotEmpty(ChartFormulas(package, "Breakpoint hit"));

            if (withBookmark)
            {
                var detail = workbook.Worksheet(3);
                Assert.Equal("History 2", detail.Name);
                Assert.Equal("=1+1", detail.Cell(2, 2).GetString());
                Assert.False(detail.Cell(2, 2).HasFormula);
                var focused = detail.Column(1).CellsUsed().Single(cell => cell.Address.RowNumber >= 7 && cell.GetDouble() == 300);
                Assert.True(focused.Style.Font.Bold);
                Assert.Equal(260, detail.Cell(7, 1).GetDouble());
                Assert.Contains(audit.CellsUsed(), cell => cell.GetString() == "=1+1" && !cell.HasFormula);
                AssertInternalLinks(package, detail.Name, "Audit Summary");
                Assert.NotEmpty(ChartFormulas(package, detail.Name));
            }
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Theory]
    [InlineData("=1+1")]
    [InlineData("+1")]
    [InlineData("-150 psi drop")]
    [InlineData("@operator")]
    [InlineData("'quoted")]
    [InlineData("A\u0000B\u001FC")]
    public void WorkbookTextStoresLiteralStrings(string value)
    {
        using var workbook = new XLWorkbook();
        var sheet = workbook.Worksheets.Add("Notes");
        WorkbookText.Set(sheet.Cell(1, 1), value);
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        stream.Position = 0;
        using var reloaded = new XLWorkbook(stream);
        var cell = reloaded.Worksheet(1).Cell(1, 1);
        Assert.Equal(WorkbookText.XmlSafe(value), cell.GetString());
        Assert.Equal(XLDataType.Text, cell.DataType);
        Assert.False(cell.HasFormula);
    }

    private static void AssertInternalLinks(SpreadsheetDocument package, string source, params string[] targets)
    {
        var part = package.WorkbookPart!;
        var sheet = part.Workbook.Descendants<DocumentFormat.OpenXml.Spreadsheet.Sheet>().Single(item => item.Name == source);
        var worksheet = (WorksheetPart)part.GetPartById(sheet.Id!);
        var links = worksheet.Worksheet.Descendants<DocumentFormat.OpenXml.Spreadsheet.Hyperlink>().ToArray();
        Assert.Equal(targets.Length, links.Length);
        foreach (var target in targets)
            Assert.Contains(links, link => link.Id is null &&
                ((link.Location?.Value ?? "").Replace("$", "", StringComparison.Ordinal) is var location &&
                    (location == $"'{target}'!A1" || location == $"{target}!A1")));
    }

    [Fact]
    public async Task ExportHtml_BookmarkOnlyIsObservationNotAnException()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();
        try
        {
            var (projectId, investigationId) = await ExportInvestigationAsync(client, rootPath, _csvContent);
            using var created = await client.PostAsJsonAsync(
                $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}",
                new { sampleSequence = 0, timestampNanoseconds = TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-08T10:00:00Z")).UnixNanoseconds,
                    title = "Operator observation", annotation = "Please verify." });
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            using var response = await client.GetAsync($"/api/investigations/{investigationId}/report.html?projectId={projectId}");
            response.EnsureSuccessStatusCode();
            var html = await response.Content.ReadAsStringAsync();
            Assert.Contains("OBSERVATIONS LOGGED", html);
            Assert.Contains("Total saved findings</p><strong>1</strong>", html);
            Assert.Contains("Operator observation", html);
            Assert.DoesNotContain("EXCEPTION FLAGGED", html);
            Assert.Contains("not a pass or proof of compliance", html);
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData("general")]
    [InlineData("frac")]
    public async Task ExportHtml_ReportsObservedThresholdDurationTimelineAndTraceability(string? presentation)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();
        try
        {
            var (projectId, _) = await ExportInvestigationAsync(client, rootPath, _csvContent);
            var epoch = DateTimeOffset.Parse("2026-11-08T10:00:00Z");
            var rows = Enumerable.Range(0, 181).Select(i =>
                $"{epoch.AddSeconds(i):O},{(i is >= 90 and < 130 ? 7100 : 8650)},{(i is >= 92 and < 134 ? 43 : 72)},{(i is >= 90 and < 130 ? 3 : 4)}");
            var csv = "Timestamp,Pressure,Slurry rate,Active pumps\n" + string.Join("\n", rows) +
                "\n\nTimestamp,Type,Name,Description\n" +
                "2026-11-08T10:01:30Z,Event,Pump trips,<script>unsafe</script>\n" +
                "2026-11-08T10:02:10Z,Event,Pump returns,Recovery starts\n";
            var sessionId = await CreateSessionAsync(client, csv);
            Assert.True(factory.SessionManager.TryExportInvestigation(sessionId, null, out var investigation));
            Assert.NotNull(investigation);
            var rule = new BreakpointExportSnapshot(Guid.NewGuid(), "Slurry rate", "LessThan", 50, true);
            var store = factory.Services.GetRequiredService<ProjectWorkspaceStore>();
            Assert.True(store.TrySaveInvestigation(projectId, investigation with
            {
                Breakpoints = [rule],
                Session = investigation.Session with { BreakpointHit = new(92, rule.BreakpointId, null) },
                UiState = new InvestigationUiStateSnapshot([], [], null, ["Pressure", "Slurry rate", "Active pumps"], Presentation: presentation),
            }, out _, out var error), error?.Message);

            using var response = await client.GetAsync($"/api/investigations/{investigation.InvestigationId}/report.html?projectId={projectId}");
            response.EnsureSuccessStatusCode();
            var html = await response.Content.ReadAsStringAsync();
            Assert.Contains(presentation == "frac" ? "Frac treatment investigation report" : "Engineering investigation report", html);
            Assert.Contains(presentation == "frac" ? "Treatment: " : "Recording: ", html);
            Assert.Contains("<strong>42 s</strong>", html);
            Assert.Contains("Observed matching samples 92 through 133", html);
            Assert.Contains("First observed non-matching sample: 134", html);
            Assert.Contains("Event: Pump trips", html);
            Assert.Contains("Event: Pump returns", html);
            Assert.Contains("&lt;script&gt;unsafe&lt;/script&gt;", html);
            Assert.DoesNotContain("<script", html);
            Assert.Contains("fill=\"#fff0d9\"", html);
            Assert.Contains("Key samples and events", html);
            Assert.Contains("Source and traceability", html);
            Assert.Contains(investigation.Recording.SourceContentHash, html);
            Assert.Contains("Print", html);
            Assert.Equal(3, System.Text.RegularExpressions.Regex.Matches(html, "<svg ").Count);
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Theory]
    [InlineData("general", "Stage", "stage")]
    [InlineData("frac", "Treatment stage", "treatment stage")]
    public async Task ExportHtml_UsesStageTerminologyAndPreservesSourceStageNames(
        string presentation, string stageLabel, string stageNoun)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();
        try
        {
            var (projectId, _) = await ExportInvestigationAsync(client, rootPath, _csvContent);
            var csv = _csvContent + "\nTimestamp,Type,Name,Description\n" +
                "2026-11-08T10:00:01Z,Stage,Pad phase,Operator label\n";
            var sessionId = await CreateSessionAsync(client, csv);
            Assert.True(factory.SessionManager.TryExportInvestigation(sessionId, null, out var investigation));
            Assert.NotNull(investigation);
            var rule = new BreakpointExportSnapshot(Guid.NewGuid(), "", TimelineBreakpoint.StageOperatorName,
                0, true, Value: "Pad phase");
            var store = factory.Services.GetRequiredService<ProjectWorkspaceStore>();
            Assert.True(store.TrySaveInvestigation(projectId, investigation with
            {
                Breakpoints = [rule],
                Session = investigation.Session with { BreakpointHit = new(2, rule.BreakpointId, null) },
                UiState = new InvestigationUiStateSnapshot([], [], null, ["Pressure", "Rate"], Presentation: presentation),
            }, out _, out var error), error?.Message);

            using var response = await client.GetAsync($"/api/investigations/{investigation.InvestigationId}/report.html?projectId={projectId}");
            response.EnsureSuccessStatusCode();
            var html = await response.Content.ReadAsStringAsync();
            Assert.Contains($"<p>{stageLabel}: Pad phase</p>", html);
            Assert.Matches($"<td>[^<]*{stageLabel}: Pad phase[^<]*</td>", html);
            Assert.Contains($"Source event and {stageNoun} names are saved timeline annotations", html);
            Assert.DoesNotContain("Treatment phase:", html);
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    private static IReadOnlyList<string> ChartFormulas(
        SpreadsheetDocument package,
        string sheetName)
    {
        var workbookPart = package.WorkbookPart;
        Assert.NotNull(workbookPart);
        var sheet = workbookPart!.Workbook.Descendants<DocumentFormat.OpenXml.Spreadsheet.Sheet>()
            .Single(item => item.Name == sheetName);
        var worksheetPart = (WorksheetPart)workbookPart.GetPartById(sheet.Id!);
        var chartPart = Assert.Single(worksheetPart.DrawingsPart!.ChartParts);
        var validator = new OpenXmlValidator();
        var chartErrors = validator.Validate(chartPart)
            .Select(error => error.Description)
            .ToArray();
        Assert.Empty(chartErrors);
        var drawingErrors = validator.Validate(worksheetPart.DrawingsPart)
            .Select(error => error.Description)
            .ToArray();
        Assert.Empty(drawingErrors);
        var axis = chartPart.ChartSpace!
            .Descendants<Chart.ValueAxis>()
            .First(item => item.AxisPosition?.Val?.Value == Chart.AxisPositionValues.Bottom);
        Assert.Equal(Chart.TickMarkValues.Outside, axis.MajorTickMark?.Val?.Value);
        Assert.Equal(Chart.TickLabelPositionValues.NextTo, axis.TickLabelPosition?.Val?.Value);
        Assert.Equal(
            Chart.CrossesValues.Minimum,
            axis.Descendants<Chart.Crosses>().First().Val?.Value);
        return chartPart.ChartSpace!
            .Descendants<Chart.Formula>()
            .Select(formula => formula.Text)
            .ToArray();
    }

    private static string CreateRootPath()
    {
        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-bookmark-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(rootPath);
        return rootPath;
    }

    private static void DeleteRoot(string rootPath)
    {
        if (Directory.Exists(rootPath))
        {
            Directory.Delete(rootPath, recursive: true);
        }
    }

    private static async Task<(Guid ProjectId, Guid InvestigationId)> ExportInvestigationAsync(
        HttpClient client,
        string rootPath,
        string csvContent)
    {
        Guid projectId;

        using (var createProjectResponse = await client.PostAsJsonAsync(
                   "/api/projects",
                   new
                   {
                       projectName = "Bookmark Test",
                       rootPath,
                   }))
        {
            using var json = await ReadJsonAsync(createProjectResponse);
            projectId = json.RootElement.GetProperty("projectId").GetGuid();
        }

        var sessionId = await CreateSessionAsync(client, csvContent);

        using var exportResponse = await client.PostAsync(
            $"/api/sessions/{sessionId}/export?projectId={projectId}",
            content: null);

        using var exportJson = await ReadJsonAsync(exportResponse);

        return (
            projectId,
            exportJson.RootElement.GetProperty("investigationId").GetGuid());
    }

    private static async Task<Guid> CreateSessionAsync(
        HttpClient client,
        string csvContent = _csvContent)
    {
        using var createSessionResponse = await client.PostAsync(
            "/api/sessions",
            CreateCsvUploadContent(csvContent, "recording.csv"));

        using var json = await ReadJsonAsync(createSessionResponse);
        return json.RootElement.GetProperty("sessionId").GetGuid();
    }

    private static MultipartFormDataContent CreateImportContent(
        Guid projectId,
        Guid investigationId,
        string csv,
        string fileName)
    {
        var content = new MultipartFormDataContent();
        content.Add(new StringContent(projectId.ToString()), "projectId");
        content.Add(new StringContent(investigationId.ToString()), "investigationId");

        var fileContent = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        content.Add(fileContent, "file", fileName);

        return content;
    }

    private static MultipartFormDataContent CreateCsvUploadContent(
        string csv,
        string fileName)
    {
        var content = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        content.Add(fileContent, "file", fileName);
        return content;
    }

    private static async Task<JsonDocument> ReadJsonAsync(
        HttpResponseMessage response)
    {
        await using var stream = await response.Content.ReadAsStreamAsync();
        return await JsonDocument.ParseAsync(stream);
    }
}
