using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using ClosedXML.Excel;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Validation;
using MetricBreak.Api.Investigations;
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
    public async Task LegacyInvestigationWithoutBookmarks_LoadsEmptyList()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-bookmark-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(rootPath);

        try
        {
            Guid projectId;
            Guid investigationId = Guid.NewGuid();

            using (var createProjectResponse = await client.PostAsJsonAsync(
                       "/api/projects",
                       new
                       {
                           projectName = "Legacy Bookmarks",
                           rootPath,
                       }))
            {
                using var json = await ReadJsonAsync(createProjectResponse);
                projectId = json.RootElement.GetProperty("projectId").GetGuid();
            }

            var investigationDirectory = Path.Combine(
                rootPath,
                ".metricbreak",
                "investigations");

            Directory.CreateDirectory(investigationDirectory);

            var revisionId = Guid.NewGuid();
            var relativePath = $"investigations/{investigationId:N}-{revisionId:N}.json";
            var revisionPath = Path.Combine(
                rootPath,
                ".metricbreak",
                relativePath.Replace('/', Path.DirectorySeparatorChar));

            await File.WriteAllTextAsync(
                revisionPath,
                $$"""
                {
                  "SchemaVersion": 1,
                  "InvestigationId": "{{investigationId}}",
                  "ExportedAtUtc": "2026-01-01T00:00:00+00:00",
                  "Recording": {
                    "SourceName": "recording.csv",
                    "SourceContentHash": "legacy-hash",
                    "SourceSizeInBytes": 64,
                    "RecordingName": "recording.csv",
                    "SampleCount": 3
                  },
                  "Session": {
                    "SequenceNumber": 0,
                    "ExecutionState": "Paused",
                    "PauseReason": "None"
                  },
                  "Breakpoints": []
                }
                """);

            var manifestPath = Path.Combine(
                rootPath,
                ".metricbreak",
                "project.mbproj.json");

            await File.WriteAllTextAsync(
                manifestPath,
                $$"""
                {
                  "SchemaVersion": 1,
                  "ProjectId": "{{projectId}}",
                  "ProjectName": "Legacy Bookmarks",
                  "CreatedAtUtc": "2026-01-01T00:00:00+00:00",
                  "UpdatedAtUtc": "2026-01-01T00:00:00+00:00",
                  "Investigations": [
                    {
                      "InvestigationId": "{{investigationId}}",
                      "RelativePath": "{{relativePath.Replace("\\", "/")}}",
                      "RecordingName": "recording.csv",
                      "SourceContentHash": "legacy-hash",
                      "SourceSizeInBytes": 64,
                      "ExportedAtUtc": "2026-01-01T00:00:00+00:00"
                    }
                  ]
                }
                """);

            using (var openResponse = await client.PostAsJsonAsync(
                       "/api/projects/open",
                       new { rootPath }))
            {
                Assert.Equal(HttpStatusCode.OK, openResponse.StatusCode);
            }

            using var listResponse = await client.GetAsync(
                $"/api/investigations/{investigationId}/bookmarks?projectId={projectId}");

            Assert.Equal(HttpStatusCode.OK, listResponse.StatusCode);

            using var listJson = await ReadJsonAsync(listResponse);
            Assert.Empty(
                listJson.RootElement.GetProperty("bookmarks").EnumerateArray().ToArray());
        }
        finally
        {
            if (Directory.Exists(rootPath))
            {
                Directory.Delete(rootPath, recursive: true);
            }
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
    public async Task Export_WritesOneSheetPerBookmarkUsingTheSavedWindow()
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

            Assert.Equal(2, workbook.Worksheets.Count);
            var windowSheet = workbook.Worksheet(1);
            var spanSheet = workbook.Worksheet(2);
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
    public async Task ExportChannels_WritesEverySampleOfEachSelectedChannel()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = CreateRootPath();

        try
        {
            const int sampleCount = 5001;
            var csv = new StringBuilder();
            csv.Append("Timestamp,Pressure,Rate\n");
            var start = DateTimeOffset.Parse("2026-11-08T10:00:00Z");
            for (var i = 0; i < sampleCount; i++)
            {
                csv.Append(start.AddSeconds(i).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'"));
                csv.Append(',');
                csv.Append(i.ToString());
                csv.Append(',');
                csv.Append((i * 10).ToString());
                csv.Append('\n');
            }

            var (projectId, investigationId) =
                await ExportInvestigationAsync(client, rootPath, csv.ToString(), ["Pressure"]);

            using var response = await client.GetAsync(
                $"/api/investigations/{investigationId}/channels.xlsx?projectId={projectId}");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.EndsWith(
                "channels.xlsx",
                response.Content.Headers.ContentDisposition?.FileNameStar
                    ?? response.Content.Headers.ContentDisposition?.FileName?.Trim('"'));

            var bytes = await response.Content.ReadAsByteArrayAsync();
            using var stream = new MemoryStream(bytes);
            using var workbook = new XLWorkbook(stream);
            var sheet = Assert.Single(workbook.Worksheets);
            Assert.Equal("Pressure", sheet.Name);
            Assert.Equal("Channel", sheet.Cell(1, 1).GetString());
            Assert.Equal("Pressure", sheet.Cell(1, 2).GetString());
            Assert.Equal(sampleCount, sheet.Cell(3, 2).GetDouble());
            Assert.Equal("Sample", sheet.Cell(5, 1).GetString());
            Assert.Equal("Pressure", sheet.Cell(5, 4).GetString());
            Assert.Equal(0, sheet.Cell(6, 1).GetDouble());
            Assert.Equal(0, sheet.Cell(6, 4).GetDouble());
            Assert.Equal(sampleCount - 1, sheet.Cell(6 + sampleCount - 1, 1).GetDouble());
            Assert.Equal(sampleCount - 1, sheet.Cell(6 + sampleCount - 1, 4).GetDouble());
            Assert.Equal(XLDataType.Text, sheet.Cell(6, 2).DataType);

            using var package = SpreadsheetDocument.Open(new MemoryStream(bytes), false);
            var formulas = ChartFormulas(package, "Pressure");
            Assert.Contains(
                formulas,
                formula => formula.Contains("$D$6:$D$5006", StringComparison.Ordinal));
        }
        finally
        {
            DeleteRoot(rootPath);
        }
    }

    [Fact]
    public async Task ExportChannels_DownloadsOneWorkbookWithOneSheetPerSelectedChannel()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var rootPath = CreateRootPath();

        try
        {
            var channels = Enumerable.Range(1, 65).Select(number => $"Channel {number}").ToArray();
            var csv = $"Timestamp,{string.Join(",", channels)},Unselected\n"
                + $"2026-11-08T10:00:00Z,{string.Join(",", Enumerable.Range(1, 66))}\n"
                + $"2026-11-08T10:00:01Z,{string.Join(",", Enumerable.Range(101, 66))}\n";
            var (projectId, investigationId) =
                await ExportInvestigationAsync(client, rootPath, csv, [channels[0]]);

            var selection = string.Join("&", channels.Reverse().Append(channels[^1])
                .Select(name => $"channel={Uri.EscapeDataString(name)}"));
            using var response = await client.GetAsync(
                $"/api/investigations/{investigationId}/channels.xlsx?projectId={projectId}&{selection}");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                response.Content.Headers.ContentType?.MediaType);

            using var stream = new MemoryStream(await response.Content.ReadAsByteArrayAsync());
            using var workbook = new XLWorkbook(stream);
            Assert.Equal(channels.Reverse(), workbook.Worksheets.Select(sheet => sheet.Name));
            for (var index = 0; index < channels.Length; index++)
            {
                var sheet = workbook.Worksheet(channels[index]);
                Assert.Equal(channels[index], sheet.Cell(5, 4).GetString());
                Assert.Equal(4, sheet.LastColumnUsed()!.ColumnNumber());
                Assert.Equal(7, sheet.LastRowUsed()!.RowNumber());
                Assert.Equal(index + 1, sheet.Cell(6, 4).GetDouble());
                Assert.Equal(index + 101, sheet.Cell(7, 4).GetDouble());
            }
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
        var store = factory.Services.GetRequiredService<SessionInvestigationStore>();
        store.Save(investigation with
        {
            Breakpoints = [unrelated, pinned],
            Session = investigation.Session with { BreakpointHit = new(2, pinned.BreakpointId, null) },
        });

        using var response = await client.GetAsync($"/api/investigations/{investigation.InvestigationId}/report.html");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync();
        Assert.Contains("<h3>Saved breakpoint definition</h3>", html);
        Assert.Contains("Pressure &gt; 9000", html);
        Assert.Contains("Minimum hold: 2.5 seconds", html);
        Assert.Contains("Minimum hold samples: 4", html);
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

    [Fact]
    public async Task ExportHtml_UsesReplayPositionWhenThereIsNoSavedHitOrBookmark()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var sessionId = await CreateSessionAsync(client);
        using var export = await client.PostAsync($"/api/sessions/{sessionId}/export", null);
        Assert.True(export.IsSuccessStatusCode);
        using var exported = await ReadJsonAsync(export);
        var reportId = exported.RootElement.GetProperty("investigationId").GetGuid();

        using var response = await client.GetAsync($"/api/investigations/{reportId}/report.html");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync();
        Assert.Contains("<h2>Replay position</h2>", html);
        Assert.Contains("Sample 0", html);
        Assert.Contains("<svg", html);
        Assert.DoesNotContain("<h2>Breakpoint hit</h2>", html);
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

    private static Task<(Guid ProjectId, Guid InvestigationId)> ExportInvestigationAsync(
        HttpClient client,
        string rootPath,
        string csvContent) =>
        ExportInvestigationAsync(client, rootPath, csvContent, selectedChannelNames: null);

    private static async Task<(Guid ProjectId, Guid InvestigationId)> ExportInvestigationAsync(
        HttpClient client,
        string rootPath,
        string csvContent,
        IReadOnlyList<string>? selectedChannelNames)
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

        using var exportResponse = selectedChannelNames is null
            ? await client.PostAsync(
                $"/api/sessions/{sessionId}/export?projectId={projectId}",
                content: null)
            : await client.PostAsJsonAsync(
                $"/api/sessions/{sessionId}/export?projectId={projectId}",
                new
                {
                    name = "Job channels",
                    uiState = new
                    {
                        selectedChannelIds = Array.Empty<string>(),
                        rightAxisChannelIds = Array.Empty<string>(),
                        selectedChannelNames,
                    },
                });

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