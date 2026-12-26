namespace MetricBreak.Ingestion.Csv;

public sealed class RecordingIntegrityException(string message) : IOException(message)
{
}
