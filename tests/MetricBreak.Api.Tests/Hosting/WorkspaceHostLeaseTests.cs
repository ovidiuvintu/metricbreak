using MetricBreak.Api.Workspaces;

namespace MetricBreak.Api.Tests.Hosting;

public sealed class WorkspaceHostLeaseTests
{
    [Fact]
    public void SameRoot_IsExclusive_AndCanBeReacquiredAfterDispose()
    {
        var root = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        try
        {
            using (var first = new WorkspaceHostLease(root))
            {
                Assert.Throws<IOException>(() => new WorkspaceHostLease(Path.Combine(root, ".")));
                Assert.Equal(first.Identity, WorkspaceHostLease.GetIdentity(root + Path.DirectorySeparatorChar));
                using var independent = new WorkspaceHostLease(Path.Combine(root, "separate"));
                Assert.NotEqual(first.Identity, independent.Identity);
            }

            // The leftover lock file never prevents a subsequent process from acquiring it.
            Assert.True(File.Exists(Path.Combine(root, ".metricbreak-host.lock")));
            using var replacement = new WorkspaceHostLease(root);
            Assert.Equal(WorkspaceHostLease.GetIdentity(root), replacement.Identity);
        }
        finally
        {
            Directory.Delete(root, true);
        }
    }
}
