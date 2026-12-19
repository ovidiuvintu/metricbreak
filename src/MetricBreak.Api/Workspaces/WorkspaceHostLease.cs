using System.Security.Cryptography;
using System.Text;

namespace MetricBreak.Api.Workspaces;

/// <summary>
/// Owns the local catalog and workspace state for the lifetime of a backend.
/// The file is deliberately left in place: deleting a lock file can allow two
/// processes to acquire different file handles for the same logical lock.
/// </summary>
internal sealed class WorkspaceHostLease : IDisposable
{
    private readonly FileStream _handle;

    internal WorkspaceHostLease(string root)
    {
        var fullRoot = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));
        Directory.CreateDirectory(fullRoot);
        var lockPath = Path.Combine(fullRoot, ".metricbreak-host.lock");
        if (File.Exists(lockPath) && (File.GetAttributes(lockPath) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("The workspace ownership file is a symbolic link.");

        try
        {
            _handle = new FileStream(lockPath, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        }
        catch (IOException exception)
        {
            throw new IOException(
                $"Cannot acquire MetricBreak workspace ownership at '{fullRoot}'. " +
                "Another backend may already be using this data directory. Close it or use a separate data directory.", exception);
        }

        Identity = GetIdentity(fullRoot);
    }

    internal string Identity { get; }

    internal static string GetIdentity(string root)
    {
        var path = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));
        if (OperatingSystem.IsWindows())
            path = path.ToUpperInvariant();
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(path)));
    }

    public void Dispose() => _handle.Dispose();
}
