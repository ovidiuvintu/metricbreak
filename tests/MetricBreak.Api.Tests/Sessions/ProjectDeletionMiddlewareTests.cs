using MetricBreak.Api.Workspaces;
using Microsoft.AspNetCore.Http;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class ProjectDeletionMiddlewareTests
{
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DeleteAndOtherApiRequestsCannotOverlap(bool deleteFirst)
    {
        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var middleware = new WorkspaceResetMiddleware(async context =>
        {
            entered.TrySetResult();
            await release.Task;
            context.Response.StatusCode = StatusCodes.Status204NoContent;
        });
        var deletion = new DefaultHttpContext();
        deletion.Request.Method = "POST";
        deletion.Request.Path = $"/api/projects/{Guid.NewGuid()}/delete";
        var save = new DefaultHttpContext();
        save.Request.Method = "POST";
        save.Request.Path = $"/api/sessions/{Guid.NewGuid()}/export";
        var first = deleteFirst ? deletion : save;
        var second = deleteFirst ? save : deletion;
        var pending = middleware.InvokeAsync(first);
        try
        {
            await entered.Task.WaitAsync(TimeSpan.FromSeconds(5));
            await middleware.InvokeAsync(second);
            Assert.Equal(StatusCodes.Status409Conflict, second.Response.StatusCode);
        }
        finally
        {
            release.TrySetResult();
            await pending;
        }
        Assert.Equal(StatusCodes.Status204NoContent, first.Response.StatusCode);
        var retry = new DefaultHttpContext();
        retry.Request.Method = second.Request.Method;
        retry.Request.Path = second.Request.Path;
        await middleware.InvokeAsync(retry);
        Assert.Equal(StatusCodes.Status204NoContent, retry.Response.StatusCode);
    }
}
