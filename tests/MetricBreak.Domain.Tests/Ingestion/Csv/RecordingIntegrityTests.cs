using System.Security.Cryptography;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Ingestion.Csv;

public sealed class RecordingIntegrityTests
{
    [Theory]
    [InlineData("valid")]
    [InlineData("same-size")]
    [InlineData("truncated")]
    [InlineData("missing-checksum")]
    [InlineData("cancelled")]
    public void Import_VerifiesExpectedArchiveIdentity(string scenario)
    {
        var path = Path.Combine(Path.GetTempPath(), $"metricbreak-integrity-{Guid.NewGuid():N}.csv");
        try
        {
            File.WriteAllText(path, "Timestamp,Pressure\n2026-12-26T00:00:00Z,100\n");
            var original = File.ReadAllBytes(path);
            var hash = Convert.ToHexString(SHA256.HashData(original));
            if (scenario == "same-size") File.WriteAllText(path, "Timestamp,Pressure\n2026-12-26T00:00:00Z,900\n");
            if (scenario == "truncated") File.WriteAllBytes(path, original[..^1]);
            if (scenario == "missing-checksum") hash = "";
            using var cancellation = new CancellationTokenSource();
            if (scenario == "cancelled") cancellation.Cancel();
            var before = File.ReadAllBytes(path);
            var importer = new CsvRecordingImporter();
            ImportedCsvRecording Import() => importer.Import(path, null, cancellationToken: cancellation.Token,
                expectedContentHash: hash, expectedSizeInBytes: original.Length);
            if (scenario == "valid") Assert.Equal(hash, Import().Recording.Source.ContentHash);
            else if (scenario == "cancelled") Assert.ThrowsAny<OperationCanceledException>(() => Import());
            else Assert.Throws<RecordingIntegrityException>(() => Import());
            Assert.Equal(before, File.ReadAllBytes(path));
        }
        finally { File.Delete(path); }
    }
}
