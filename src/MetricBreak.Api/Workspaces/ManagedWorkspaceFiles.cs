namespace MetricBreak.Api.Workspaces;

internal static class ManagedWorkspaceFiles
{
    internal static bool IsId(string name) => Guid.TryParseExact(name, "N", out _);

    internal static void EnsureLocalDirectories(string directory)
    {
        for (var current = new DirectoryInfo(directory); current is not null; current = current.Parent)
        {
            if (current.Exists && (current.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException("A managed directory is a symbolic link or junction.");
        }
    }

    internal static string[] List(string directory, string pattern, Func<string, bool> isManagedName)
    {
        EnsureLocalDirectories(directory);
        try
        {
            return Directory.EnumerateFiles(directory, pattern, SearchOption.TopDirectoryOnly)
                .Where(path => isManagedName(Path.GetFileNameWithoutExtension(path))).ToArray();
        }
        catch (DirectoryNotFoundException)
        {
            return [];
        }
    }

    internal static void Delete(string path)
    {
        EnsureLocalDirectories(Path.GetDirectoryName(path)!);
        try
        {
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("A managed file is a symbolic link.");
        }
        catch (FileNotFoundException)
        {
            return;
        }
        catch (DirectoryNotFoundException)
        {
            return;
        }

        File.Delete(path);
    }
}
