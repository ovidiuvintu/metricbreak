using MetricBreak.Api.Tests.Sessions;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace MetricBreak.Api.Tests.Triage;

public sealed class TriageUploadLimitTests
{
    [Fact]
    public void UploadLimit_HoldsSeveralJobLogs()
    {
        using var factory = new MetricBreakApiFactory();
        _ = factory.CreateClient();

        const long severalJobLogs = 8L * 16 * 1024 * 1024;
        var form = factory.Services.GetRequiredService<IOptions<FormOptions>>().Value;
        var kestrel = factory.Services.GetRequiredService<IOptions<KestrelServerOptions>>().Value;

        Assert.True(form.MultipartBodyLengthLimit >= severalJobLogs);
        Assert.True(kestrel.Limits.MaxRequestBodySize >= form.MultipartBodyLengthLimit);
    }
}
