using System.Text.Json;
using MetricBreak.Api.Persistence;
using MetricBreak.Api.Sessions;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.CsvMappings;

public sealed record CsvMappingColumn(string Name, string? Unit);

public sealed record SaveCsvMappingRequest(
    string Name, CsvMappingColumn[] Columns, int TimestampColumnIndex, string TimestampFormat,
    IReadOnlyList<CsvChannelMapping>? ChannelMappings = null,
    int? TimestampTimeColumnIndex = null);

public sealed record CsvMappingProfile(
    Guid Id, string Name, CsvMappingColumn[] Columns, int TimestampColumnIndex, string TimestampFormat,
    IReadOnlyList<CsvChannelMapping>? ChannelMappings = null,
    int? TimestampTimeColumnIndex = null)
{
    internal TimestampMapping Mapping => TimestampMappingReader.Read(TimestampColumnIndex, TimestampFormat, TimestampTimeColumnIndex)!;
}

/// <summary>Local, recording-independent timestamp and channel mappings. One profile per exact ordered header/unit signature.</summary>
public sealed class CsvMappingStore
{
    private const int MaxProfiles = 100;
    private const long MaxFileBytes = 16 * 1024 * 1024;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true };
    private readonly string _path;
    private readonly object _gate = new();

    public CsvMappingStore() : this(Path.Combine(LocalDataDirectory.Root(), "csv-mappings.json")) { }

    public CsvMappingStore(string path) => _path = Path.GetFullPath(path);

    public IReadOnlyList<CsvMappingProfile> List()
    {
        lock (_gate) return Read().OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase).ThenBy(p => p.Id).ToArray();
    }

    public CsvMappingProfile? Find(IReadOnlyList<string> headers, IReadOnlyList<string?> units)
    {
        lock (_gate)
        {
            var signature = headers.Select((name, index) => new CsvMappingColumn(name, units[index])).ToArray();
            return Read().SingleOrDefault(profile => profile.Columns.SequenceEqual(signature));
        }
    }

    public CsvMappingProfile Save(SaveCsvMappingRequest request)
    {
        var format = Validate(request);
        lock (_gate)
        {
            var profiles = Read();
            var existing = profiles.SingleOrDefault(p => p.Columns.SequenceEqual(request.Columns));
            if (existing is null && profiles.Count >= MaxProfiles)
                throw new ArgumentException($"At most {MaxProfiles} CSV mappings can be saved. Remove an unused mapping first.");

            var profile = new CsvMappingProfile(existing?.Id ?? Guid.NewGuid(), request.Name.Trim(),
                request.Columns.ToArray(), request.TimestampColumnIndex, format,
                request.ChannelMappings is { Count: > 0 } ? request.ChannelMappings.ToArray() : null, request.TimestampTimeColumnIndex);
            if (existing is not null) profiles.Remove(existing);
            profiles.Add(profile);
            Write(profiles);
            return profile;
        }
    }

    public bool Delete(Guid id)
    {
        lock (_gate)
        {
            var profiles = Read();
            if (profiles.RemoveAll(p => p.Id == id) == 0) return false;
            Write(profiles);
            return true;
        }
    }

    internal void DeleteAll()
    {
        lock (_gate) File.Delete(_path);
    }

    private static string Validate(SaveCsvMappingRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Name) || request.Name.Trim().Length > 100)
            throw new ArgumentException("Enter a mapping name of at most 100 characters.");
        if (request.Columns is null || request.Columns.Length < 2 ||
            request.Columns.Length > RecordingLimits.MaximumChannels + (request.TimestampTimeColumnIndex is null ? 1 : 2) ||
            request.Columns.Any(c => c is null || string.IsNullOrWhiteSpace(c.Name) || c.Name.Length > 256 ||
                c.Unit?.Length > 128) ||
            request.Columns.Select(c => c.Name).Distinct(StringComparer.Ordinal).Count() != request.Columns.Length)
            throw new ArgumentException("The mapping must contain unique, valid CSV column names and units.");
        if (request.TimestampColumnIndex < 0 || request.TimestampColumnIndex >= request.Columns.Length)
            throw new ArgumentException("The timestamp column is outside the mapping header.");
        if (request.TimestampTimeColumnIndex is int time &&
            (time < 0 || time >= request.Columns.Length || time == request.TimestampColumnIndex || request.Columns.Length < 3))
            throw new ArgumentException("The time column must be distinct and inside the mapping header with at least one telemetry channel.");
        CsvChannelMappings.Validate(request.Columns.Select(c => c.Name).ToArray(),
            request.Columns.Select(c => c.Unit).ToArray(), request.TimestampColumnIndex, request.ChannelMappings, request.TimestampTimeColumnIndex);
        return (TimestampMappingReader.Read(request.TimestampColumnIndex, request.TimestampFormat, request.TimestampTimeColumnIndex)
            ?? throw new ArgumentException("A timestamp format is required.")).Format.ToString();
    }

    private List<CsvMappingProfile> Read()
    {
        if (!File.Exists(_path)) return [];
        if (new FileInfo(_path).Length > MaxFileBytes)
            throw new InvalidDataException("The CSV mapping library is too large.");

        var document = JsonSerializer.Deserialize<MappingDocument>(File.ReadAllText(_path), Json);
        if (document is null || document.Version != 1 || document.Profiles is null ||
            document.Profiles.Count > MaxProfiles)
            throw new InvalidDataException("The CSV mapping library has an unsupported or invalid format.");

        var ids = new HashSet<Guid>();
        var validated = new List<CsvMappingProfile>();
        foreach (var profile in document.Profiles)
        {
            if (profile is null || profile.Id == Guid.Empty || !ids.Add(profile.Id))
                throw new InvalidDataException("The CSV mapping library contains an invalid identifier.");
            Validate(new(profile.Name, profile.Columns, profile.TimestampColumnIndex, profile.TimestampFormat, profile.ChannelMappings, profile.TimestampTimeColumnIndex));
            if (validated.Any(p => p.Columns.SequenceEqual(profile.Columns)))
                throw new InvalidDataException("The CSV mapping library contains duplicate header signatures.");
            validated.Add(profile);
        }
        return validated;
    }

    private void Write(List<CsvMappingProfile> profiles)
    {
        var json = JsonSerializer.Serialize(new MappingDocument(1, profiles), Json);
        if (System.Text.Encoding.UTF8.GetByteCount(json) > MaxFileBytes)
            throw new ArgumentException("The CSV mapping library is too large.");
        AtomicJsonFile.Write(_path, json);
    }

    private sealed record MappingDocument(int Version, List<CsvMappingProfile> Profiles);
}
