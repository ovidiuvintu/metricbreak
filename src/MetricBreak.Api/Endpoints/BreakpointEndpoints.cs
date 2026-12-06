
using MetricBreak.Api.Breakpoints;
using MetricBreak.Api.Sessions;
using MetricBreak.Domain.Breakpoints;

namespace MetricBreak.Api.Endpoints;

internal static class BreakpointEndpoints
{
    private const string _breakpointTag = "Breakpoints";

    public static WebApplication MapBreakpointEndpoints(
        this WebApplication app)
    {
        app.MapPost(
            "/api/sessions/{sessionId:guid}/breakpoints",
            (
                Guid sessionId,
                CreateBreakpointRequest request,
                ReplaySessionManager manager) =>
            {
                if (!Enum.TryParse<ComparisonOperator>(
                        request.Operator,
                        ignoreCase: true,
                        out var comparisonOperator))
                {
                    return Results.BadRequest(new
                    {
                        Error = "InvalidComparisonOperator",
                        Message = "Comparison operator is invalid."
                    });
                }

                try
                {
                    var found = manager.TryAddTypedBreakpoint(
                        sessionId,
                        request.ChannelId,
                        comparisonOperator,
                        request.Threshold,
                        request.Value,
                        out var breakpoint,
                        out var unknownChannel, request.Stateful);

                    if (!found)
                        return Results.NotFound();

                    if (unknownChannel)
                    {
                        return Results.BadRequest(new
                        {
                            Error = "UnknownChannelId",
                            Message = "Channel ID is not part of this recording."
                        });
                    }

                    if (breakpoint is null)
                        return Results.Problem(
                            "Breakpoint was not created.");

                    var response = BreakpointResponseMapper.Map(
                        breakpoint,
                        isEnabled: true);

                    return Results.Created(
                        $"/api/sessions/{sessionId}/breakpoints/{response.BreakpointId}",
                        response);
                }
                catch (ArgumentOutOfRangeException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
            })
            .WithName("CreateSessionBreakpoint")
            .WithTags(_breakpointTag)
            .Produces<BreakpointResponse>(
                StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapPut(
            "/api/sessions/{sessionId:guid}/breakpoints/{breakpointId:guid}",
            (Guid sessionId, Guid breakpointId, UpdateBreakpointRequest request, ReplaySessionManager manager) =>
            {
                if (!Enum.TryParse<ComparisonOperator>(request.Operator, true, out var comparisonOperator) ||
                    !Enum.IsDefined(comparisonOperator))
                    return Results.BadRequest(new { Error = "Comparison operator is invalid." });

                try
                {
                    var response = manager.UpdateBreakpoint(sessionId, breakpointId, request.ChannelId,
                        comparisonOperator, request.Threshold, request.Value, request.Stateful);
                    return response is null ? Results.NotFound() : Results.Ok(response);
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new { Error = exception.Message });
                }
            })
            .WithName("UpdateSessionBreakpoint")
            .WithTags(_breakpointTag)
            .Produces<BreakpointResponse>()
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapPost(
            "/api/sessions/{sessionId:guid}/breakpoints/frozen-row",
            (Guid sessionId, CreateFrozenRowBreakpointRequest request, ReplaySessionManager manager) =>
            {
                try
                {
                    var breakpoint = manager.AddFrozenRowBreakpoint(sessionId, request.MinimumSeconds);
                    if (breakpoint is null)
                        return Results.NotFound();

                    return Results.Created($"/api/sessions/{sessionId}/breakpoints/{breakpoint.Id}",
                        BreakpointResponseMapper.Map(breakpoint, isEnabled: true));
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new { Error = exception.Message });
                }
            })
            .WithName("CreateSessionFrozenRowBreakpoint")
            .WithTags(_breakpointTag)
            .Produces<BreakpointResponse>(StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapPost(
            "/api/sessions/{sessionId:guid}/breakpoints/missing-data",
            (
                Guid sessionId,
                CreateMissingDataBreakpointRequest request,
                ReplaySessionManager manager) =>
            {
                try
                {
                    var found = manager.TryAddMissingDataBreakpoint(
                        sessionId,
                        request.MinimumSeconds,
                        request.ChannelId,
                        out var breakpoint,
                        out var unknownChannel);

                    if (!found)
                        return Results.NotFound();

                    if (unknownChannel)
                    {
                        return Results.BadRequest(new
                        {
                            Error = "UnknownChannelId",
                            Message = "Channel ID is not part of this recording."
                        });
                    }

                    if (breakpoint is null)
                        return Results.Problem(
                            "Breakpoint was not created.");

                    var response = BreakpointResponseMapper.Map(
                        breakpoint,
                        isEnabled: true);

                    return Results.Created(
                        $"/api/sessions/{sessionId}/breakpoints/{response.BreakpointId}",
                        response);
                }
                catch (ArgumentOutOfRangeException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
            })
            .WithName("CreateSessionMissingDataBreakpoint")
            .WithTags(_breakpointTag)
            .Produces<BreakpointResponse>(
                StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapPost(
            "/api/sessions/{sessionId:guid}/breakpoints/timeline",
            (
                Guid sessionId,
                CreateTimelineBreakpointRequest request,
                ReplaySessionManager manager) =>
            {
                try
                {
                    var found = manager.TryAddTimelineBreakpoint(
                        sessionId,
                        request.Kind,
                        request.Name,
                        out var breakpoint);

                    if (!found)
                        return Results.NotFound();

                    if (breakpoint is null)
                        return Results.Problem(
                            "Breakpoint was not created.");

                    var response = BreakpointResponseMapper.Map(
                        breakpoint,
                        isEnabled: true);

                    return Results.Created(
                        $"/api/sessions/{sessionId}/breakpoints/{response.BreakpointId}",
                        response);
                }
                catch (ArgumentOutOfRangeException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
            })
            .WithName("CreateSessionTimelineBreakpoint")
            .WithTags(_breakpointTag)
            .Produces<BreakpointResponse>(
                StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapPost(
            "/api/sessions/{sessionId:guid}/breakpoints/composite",
            (
                Guid sessionId,
                CreateCompositeBreakpointRequest request,
                ReplaySessionManager manager) =>
            {
                if (!Enum.TryParse<LogicalOperator>(
                        request.LogicalOperator,
                        ignoreCase: true,
                        out var logicalOperator))
                {
                    return Results.BadRequest(new
                    {
                        Error = "InvalidLogicalOperator",
                        Message = "Logical operator is invalid. Use And or Or."
                    });
                }

                if (request.Conditions is null || request.Conditions.Count < 2)
                {
                    return Results.BadRequest(new
                    {
                        Error = "InvalidCompositeConditions",
                        Message = "Composite breakpoints require at least two conditions."
                    });
                }

                var parsedConditions = new List<BreakpointCondition>(request.Conditions.Count);

                foreach (var condition in request.Conditions)
                {
                    if (!Enum.TryParse<ComparisonOperator>(
                            condition.Operator,
                            ignoreCase: true,
                            out var comparisonOperator) || !Enum.IsDefined(comparisonOperator))
                    {
                        return Results.BadRequest(new
                        {
                            Error = "InvalidComparisonOperator",
                            Message = "Comparison operator is invalid."
                        });
                    }

                    try
                    {
                        parsedConditions.Add(new BreakpointCondition(
                            condition.ChannelId, comparisonOperator, condition.Threshold,
                            manager.ParseConditionValue(sessionId, condition.ChannelId, comparisonOperator, condition.Value), condition.Stateful));
                    }
                    catch (ArgumentException exception)
                    {
                        return Results.BadRequest(new { Error = exception.Message });
                    }
                }

                try
                {
                    var found = manager.TryAddCompositeBreakpoint(
                        sessionId,
                        logicalOperator,
                        parsedConditions,
                        out var breakpoint,
                        out var unknownChannel);

                    if (!found)
                        return Results.NotFound();

                    if (unknownChannel)
                    {
                        return Results.BadRequest(new
                        {
                            Error = "UnknownChannelId",
                            Message = "One or more channel IDs are not part of this recording."
                        });
                    }

                    if (breakpoint is null)
                        return Results.Problem("Composite breakpoint was not created.");

                    var response = new CompositeBreakpointResponse(
                        BreakpointId: breakpoint.Id,
                        LogicalOperator: breakpoint.LogicalOperator.ToString(),
                        Conditions: breakpoint.Conditions
                            .Select(condition => new BreakpointConditionRequest(
                                condition.ChannelId,
                                condition.Operator.ToString(),
                                condition.Threshold,
                                BreakpointValueParser.ToWire(condition.ExpectedValue), condition.Stateful))
                            .ToArray(),
                        IsEnabled: true);

                    return Results.Created(
                        $"/api/sessions/{sessionId}/breakpoints/{response.BreakpointId}",
                        response);
                }
                catch (ArgumentOutOfRangeException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
            })
            .WithName("CreateSessionCompositeBreakpoint")
            .WithTags(_breakpointTag)
            .Produces<CompositeBreakpointResponse>(
                StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapGet(
            "/api/sessions/{sessionId:guid}/breakpoints",
            (
                Guid sessionId,
                ReplaySessionManager manager) =>
            {
                var found = manager.TryGetBreakpointResponses(
                    sessionId,
                    out var breakpoints);

                var foundComposites = manager.TryGetCompositeBreakpoints(
                    sessionId,
                    out var compositeBreakpoints);

                if (!found || !foundComposites || breakpoints is null || compositeBreakpoints is null)
                    return Results.NotFound();

                var response = new BreakpointsResponse(
                    breakpoints,
                    compositeBreakpoints
                        .Select(registered => new CompositeBreakpointResponse(
                            BreakpointId: registered.Breakpoint.Id,
                            LogicalOperator: registered.Breakpoint.LogicalOperator.ToString(),
                            Conditions: registered.Breakpoint.Conditions
                                .Select(condition => new BreakpointConditionRequest(
                                    condition.ChannelId,
                                    condition.Operator.ToString(),
                                    condition.Threshold,
                                    BreakpointValueParser.ToWire(condition.ExpectedValue), condition.Stateful))
                                .ToArray(),
                            IsEnabled: registered.IsEnabled))
                        .ToArray());

                return Results.Ok(response);
            })
            .WithName("GetSessionBreakpoints")
            .WithTags(_breakpointTag)
            .Produces<BreakpointsResponse>(
                StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        app.MapDelete(
            "/api/sessions/{sessionId:guid}/breakpoints/{breakpointId:guid}",
            (
                Guid sessionId,
                Guid breakpointId,
                ReplaySessionManager manager) =>
            {
                var found = manager.TryRemoveBreakpoint(
                    sessionId,
                    breakpointId,
                    out var removed);

                if (!found || !removed)
                    return Results.NotFound();

                return Results.NoContent();
            })
            .WithName("DeleteSessionBreakpoint")
            .WithTags(_breakpointTag)
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound);

        app.MapPatch(
            "/api/sessions/{sessionId:guid}/breakpoints/{breakpointId:guid}",
            (
                Guid sessionId,
                Guid breakpointId,
                SetBreakpointEnabledRequest request,
                ReplaySessionManager manager) =>
            {
                var found = manager.TrySetBreakpointEnabled(
                    sessionId,
                    breakpointId,
                    request.IsEnabled,
                    out var updated);

                if (!found || !updated)
                    return Results.NotFound();

                return Results.NoContent();
            })
            .WithName("SetSessionBreakpointEnabled")
            .WithTags(_breakpointTag)
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound);

        app.MapPost(
            "/api/sessions/{sessionId:guid}/breakpoints/{breakpointId:guid}/run",
            (
                Guid sessionId,
                Guid breakpointId,
                RunBreakpointRequest request,
                ReplaySessionManager manager) =>
            {
                var forward = !string.Equals(
                    request.Direction,
                    "Backward",
                    StringComparison.OrdinalIgnoreCase);

                var found = manager.TryRunToBreakpointWithSnapshot(
                    sessionId,
                    breakpointId,
                    forward,
                    out var stop,
                    out var snapshot,
                    out var unknownBreakpoint);

                if (!found || snapshot is null)
                    return Results.NotFound();

                if (unknownBreakpoint)
                {
                    return Results.NotFound(new
                    {
                        Error = "UnknownBreakpoint",
                        Message = "Breakpoint was not found for this session.",
                    });
                }

                var session = SessionStateResponseMapper.Map(snapshot);
                var hitBreakpoint = stop is not null;
                var reachedEndOfRecording =
                    !hitBreakpoint &&
                    forward &&
                    snapshot.ExecutionState.PauseReason ==
                    Domain.Replay.ReplayPauseReason.EndOfRecording;
                var reachedStartOfRecording =
                    !hitBreakpoint &&
                    !forward &&
                    snapshot.ExecutionState.PauseReason ==
                    Domain.Replay.ReplayPauseReason.StartOfRecording;

                return Results.Ok(new ContinueResponse(
                    Executed: true,
                    HitBreakpoint: hitBreakpoint,
                    ReachedEndOfRecording: reachedEndOfRecording,
                    Stop: stop is null
                        ? null
                        : ContinueResponseMapper.Map(stop),
                    Session: session,
                    ReachedStartOfRecording: reachedStartOfRecording));
            })
            .WithName("RunSessionBreakpoint")
            .WithTags(_breakpointTag)
            .Produces<ContinueResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapGet(
            "/api/sessions/{sessionId:guid}/breakpoint-hits",
            (
                Guid sessionId,
                long from,
                long to,
                int? maxHits,
                ReplaySessionManager manager) =>
            {
                if (to <= from)
                {
                    return Results.BadRequest(new
                    {
                        Error = "InvalidRange",
                        Message = "Parameter 'to' must be greater than 'from'.",
                    });
                }

                var limit = maxHits is > 0 and <= 10_000 ? maxHits.Value : 2000;

                if (!manager.TryListBreakpointHitsInRange(
                        sessionId,
                        from,
                        to,
                        limit,
                        out var response)
                    || response is null)
                {
                    return Results.NotFound();
                }

                return Results.Ok(response);
            })
            .WithName("ListSessionBreakpointHits")
            .WithTags(_breakpointTag)
            .Produces<BreakpointHitsResponse>(
                StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapGet(
            "/api/sessions/{sessionId:guid}/breakpoints/coverage",
            (Guid sessionId, ReplaySessionManager manager) =>
            {
                if (!manager.TryMeasureBreakpointCoverage(sessionId, out var response)
                    || response is null)
                {
                    return Results.NotFound();
                }

                return Results.Ok(response);
            })
            .WithName("MeasureSessionBreakpointCoverage")
            .WithTags(_breakpointTag)
            .Produces<BreakpointCoverageResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        return app;
    }
}

