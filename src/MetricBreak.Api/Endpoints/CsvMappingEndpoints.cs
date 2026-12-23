using System.Text.Json;
using MetricBreak.Api.CsvMappings;

namespace MetricBreak.Api.Endpoints;

internal static class CsvMappingEndpoints
{
    public static void MapCsvMappingEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/csv-mappings").WithTags("CSV mappings");
        group.MapGet("", (CsvMappingStore store) => Execute(() => Results.Ok(store.List())));
        group.MapPut("", (SaveCsvMappingRequest request, CsvMappingStore store) =>
            Execute(() => Results.Ok(store.Save(request))));
        group.MapDelete("/{id:guid}", (Guid id, CsvMappingStore store) =>
            Execute(() => store.Delete(id) ? Results.NoContent() : Results.NotFound(new { Error = "CSV mapping not found." })));
    }

    private static IResult Execute(Func<IResult> action)
    {
        try { return action(); }
        catch (ArgumentException exception) { return Results.BadRequest(new { Error = exception.Message }); }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException or InvalidDataException)
        {
            return Results.Json(new { Error = "Unable to read or write the local CSV mapping library." },
                statusCode: StatusCodes.Status500InternalServerError);
        }
    }
}
