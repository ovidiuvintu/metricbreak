namespace MetricBreak.Api;

public static class UploadLimits
{
    public const long MaxFileBytes = 512L * 1024 * 1024;

    public const long RequestOverheadBytes = 1024 * 1024;

    public const long MaxRequestBytes = MaxFileBytes + RequestOverheadBytes;

    public const string Message = "Triage can upload 512 MB at a time.";
}
