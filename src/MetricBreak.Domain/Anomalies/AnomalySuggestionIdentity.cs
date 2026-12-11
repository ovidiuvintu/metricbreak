using System.Security.Cryptography;
using System.Text;

namespace MetricBreak.Domain.Anomalies;

public static class AnomalySuggestionIdentity
{
    private static readonly Encoding StrictUtf8 = new UTF8Encoding(false, true);

    public static string Create(
        Guid recordingId, string algorithmVersion, AnomalySensitivity sensitivity,
        AnomalyScope scope, Guid? channelId, AnomalyType anomalyType,
        long startSequence, long endSequence, long triggerSequence)
    {
        if (recordingId == Guid.Empty)
            throw new ArgumentException("Recording ID cannot be empty.", nameof(recordingId));
        if (string.IsNullOrWhiteSpace(algorithmVersion))
            throw new ArgumentException("Algorithm version is required.", nameof(algorithmVersion));
        if (!Enum.IsDefined(sensitivity))
            throw new ArgumentOutOfRangeException(nameof(sensitivity));
        if (!Enum.IsDefined(scope))
            throw new ArgumentOutOfRangeException(nameof(scope));
        if (!Enum.IsDefined(anomalyType))
            throw new ArgumentOutOfRangeException(nameof(anomalyType));
        if ((scope == AnomalyScope.Channel && (channelId is null || channelId == Guid.Empty)) ||
            (scope == AnomalyScope.Recording && channelId is not null))
            throw new ArgumentException("Channel identity must be present only for channel anomalies.", nameof(channelId));
        if (startSequence < 0)
            throw new ArgumentOutOfRangeException(nameof(startSequence));
        if (endSequence < startSequence)
            throw new ArgumentOutOfRangeException(nameof(endSequence));
        if (triggerSequence < startSequence || triggerSequence > endSequence)
            throw new ArgumentOutOfRangeException(nameof(triggerSequence));

        using var buffer = new MemoryStream();
        using (var writer = new BinaryWriter(buffer, StrictUtf8, leaveOpen: true))
        {
            writer.Write("MetricBreak.AnomalySuggestion.v1");
            writer.Write(recordingId.ToString("N"));
            writer.Write(algorithmVersion);
            writer.Write((int)sensitivity);
            writer.Write((int)scope);
            writer.Write(channelId?.ToString("N") ?? string.Empty);
            writer.Write((int)anomalyType);
            writer.Write(startSequence);
            writer.Write(endSequence);
            writer.Write(triggerSequence);
        }

        return Convert.ToHexString(SHA256.HashData(buffer.GetBuffer().AsSpan(0, checked((int)buffer.Length))));
    }
}
