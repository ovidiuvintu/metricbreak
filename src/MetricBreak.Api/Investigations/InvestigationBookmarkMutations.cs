namespace MetricBreak.Api.Investigations;

internal static class InvestigationBookmarkMutations
{
    public static ExportedInvestigation Normalize(ExportedInvestigation investigation)
    {
        ArgumentNullException.ThrowIfNull(investigation);

        return investigation.Bookmarks is not null
            ? investigation
            : investigation with { Bookmarks = Array.Empty<InvestigationBookmarkSnapshot>() };
    }

    public static IReadOnlyList<InvestigationBookmarkSnapshot> Sort(
        IEnumerable<InvestigationBookmarkSnapshot> bookmarks)
    {
        return bookmarks
            .OrderBy(bookmark => bookmark.SampleSequence)
            .ThenBy(bookmark => bookmark.CreatedAtUtc)
            .ThenBy(bookmark => bookmark.BookmarkId)
            .ToArray();
    }

    internal static string? ValidateText(string? title, string? annotation)
    {
        if (title?.Trim().Length > 200)
            return "Bookmark titles must be at most 200 characters.";
        if (annotation?.Trim().Length > 10_000)
            return "Bookmark notes must be at most 10,000 characters.";

        return null;
    }

    public static bool TryValidateSequence(
        ExportedInvestigation investigation,
        long sampleSequence,
        out string? error)
    {
        error = null;

        if (sampleSequence < 0 ||
            sampleSequence >= investigation.Recording.SampleCount)
        {
            error = $"Sample sequence {sampleSequence} is outside the recording.";
            return false;
        }

        return true;
    }

    public const int MaxChartWindowCount = 5000;
    public const int MaxChartChannels = 64;

    public static bool TryNormalizeChart(
        BookmarkChartSnapshot? chart,
        long sampleCount,
        out BookmarkChartSnapshot? normalized,
        out string? error)
    {
        normalized = null;
        error = null;
        if (chart is null)
            return true;

        if (chart.WindowStart < 0 ||
            chart.WindowCount < 1 ||
            chart.WindowCount > MaxChartWindowCount)
        {
            error = "Bookmark chart window is invalid.";
            return false;
        }

        if (sampleCount < 1 || chart.WindowStart >= sampleCount)
        {
            error = "Bookmark chart window is outside the recording.";
            return false;
        }

        var names = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in chart.ChannelNames ?? [])
        {
            if (string.IsNullOrWhiteSpace(name))
                continue;

            var trimmed = name.Trim();
            if (trimmed.Length > 200)
                trimmed = trimmed[..200];
            if (!seen.Add(trimmed))
                continue;

            names.Add(trimmed);
            if (names.Count == MaxChartChannels)
                break;
        }

        if (names.Count == 0)
        {
            error = "Bookmark chart needs a channel.";
            return false;
        }

        var count = (int)Math.Min(
            chart.WindowCount,
            Math.Min(MaxChartWindowCount, sampleCount - chart.WindowStart));

        normalized = new BookmarkChartSnapshot(
            chart.WindowStart,
            count,
            names,
            NormalizeRightAxisNames(chart.RightAxisNames, names),
            NormalizeAxisPins(chart.AxisPins, names));
        return true;
    }

    public static InvestigationBookmarkSnapshot Create(
        long sampleSequence,
        long timestampNanoseconds,
        string? title,
        string? annotation,
        BookmarkChartSnapshot? chart = null)
    {
        var now = DateTimeOffset.UtcNow;

        return new InvestigationBookmarkSnapshot(
            BookmarkId: Guid.NewGuid(),
            SampleSequence: sampleSequence,
            TimestampNanoseconds: timestampNanoseconds,
            Title: NormalizeOptionalText(title),
            Annotation: NormalizeOptionalText(annotation),
            CreatedAtUtc: now,
            ModifiedAtUtc: now,
            Chart: chart);
    }

    public static ExportedInvestigation Add(
        ExportedInvestigation investigation,
        InvestigationBookmarkSnapshot bookmark)
    {
        investigation = Normalize(investigation);

        var bookmarks = investigation.Bookmarks!.ToList();
        bookmarks.Add(bookmark);

        return investigation with
        {
            ExportedAtUtc = DateTimeOffset.UtcNow,
            Bookmarks = Sort(bookmarks),
        };
    }

    public static bool TryUpdate(
        ExportedInvestigation investigation,
        Guid bookmarkId,
        string? title,
        string? annotation,
        out ExportedInvestigation? updated,
        out string? error)
    {
        investigation = Normalize(investigation);
        updated = null;
        error = null;

        var existing = investigation.Bookmarks!
            .FirstOrDefault(bookmark => bookmark.BookmarkId == bookmarkId);

        if (existing is null)
        {
            error = "Bookmark was not found.";
            return false;
        }

        var replacement = existing with
        {
            Title = NormalizeOptionalText(title),
            Annotation = NormalizeOptionalText(annotation),
            ModifiedAtUtc = DateTimeOffset.UtcNow,
        };

        var bookmarks = investigation.Bookmarks!
            .Select(bookmark =>
                bookmark.BookmarkId == bookmarkId ? replacement : bookmark)
            .ToArray();

        updated = investigation with
        {
            ExportedAtUtc = DateTimeOffset.UtcNow,
            Bookmarks = Sort(bookmarks),
        };

        return true;
    }

    public static bool TryApplyTransaction(
        ExportedInvestigation investigation,
        IReadOnlyList<ExportBookmarkSnapshot>? upserts,
        IReadOnlyList<Guid>? deletedBookmarkIds,
        out ExportedInvestigation? updated,
        out string? error)
    {
        investigation = Normalize(investigation);
        updated = null;
        error = null;

        var deleteSet = new HashSet<Guid>();
        if (deletedBookmarkIds is not null)
        {
            foreach (var bookmarkId in deletedBookmarkIds)
            {
                if (bookmarkId == Guid.Empty)
                {
                    error = "Bookmark id is required.";
                    return false;
                }

                deleteSet.Add(bookmarkId);
            }
        }

        var prior = new Dictionary<Guid, InvestigationBookmarkSnapshot>();
        foreach (var bookmark in investigation.Bookmarks!)
            prior.TryAdd(bookmark.BookmarkId, bookmark);

        var upsertList = upserts ?? Array.Empty<ExportBookmarkSnapshot>();
        var seen = new HashSet<Guid>();
        foreach (var upsert in upsertList)
        {
            if (upsert.BookmarkId == Guid.Empty)
            {
                error = "Bookmark id is required.";
                return false;
            }

            if (!seen.Add(upsert.BookmarkId))
            {
                error = "Bookmark ids must be unique.";
                return false;
            }

            if (deleteSet.Contains(upsert.BookmarkId))
            {
                error = "A bookmark cannot be saved and deleted in the same request.";
                return false;
            }

            if (!TryValidateSequence(investigation, upsert.SampleSequence, out error))
                return false;

            if ((!prior.TryGetValue(upsert.BookmarkId, out var existing) ||
                 existing.Title != upsert.Title || existing.Annotation != upsert.Annotation) &&
                (error = ValidateText(upsert.Title, upsert.Annotation)) is not null)
                return false;

            if (upsert.Chart is not null &&
                !TryNormalizeChart(
                    upsert.Chart,
                    investigation.Recording.SampleCount,
                    out _,
                    out error))
            {
                return false;
            }
        }

        var now = DateTimeOffset.UtcNow;
        var bookmarks = new Dictionary<Guid, InvestigationBookmarkSnapshot>();

        // A bookmark list is the complete set. Omitting it keeps the saved bookmarks.
        if (upserts is null)
        {
            foreach (var (bookmarkId, bookmark) in prior)
            {
                if (!deleteSet.Contains(bookmarkId))
                    bookmarks[bookmarkId] = bookmark;
            }
        }
        else
        {
            foreach (var upsert in upsertList)
            {
                prior.TryGetValue(upsert.BookmarkId, out var existing);
                var chart = existing?.Chart;
                if (upsert.Chart is not null &&
                    TryNormalizeChart(
                        upsert.Chart,
                        investigation.Recording.SampleCount,
                        out var normalized,
                        out _) &&
                    normalized is not null)
                {
                    chart = normalized;
                }

                bookmarks[upsert.BookmarkId] = new InvestigationBookmarkSnapshot(
                    upsert.BookmarkId,
                    upsert.SampleSequence,
                    upsert.TimestampNanoseconds,
                    NormalizeOptionalText(upsert.Title),
                    NormalizeOptionalText(upsert.Annotation),
                    existing?.CreatedAtUtc ?? now,
                    now,
                    chart);
            }

            foreach (var bookmarkId in deleteSet)
                bookmarks.Remove(bookmarkId);
        }

        updated = investigation with
        {
            ExportedAtUtc = now,
            Bookmarks = Sort(bookmarks.Values),
        };
        return true;
    }

    public static bool TryDelete(
        ExportedInvestigation investigation,
        Guid bookmarkId,
        out ExportedInvestigation? updated,
        out string? error)
    {
        investigation = Normalize(investigation);
        updated = null;
        error = null;

        var bookmarks = investigation.Bookmarks!
            .Where(bookmark => bookmark.BookmarkId != bookmarkId)
            .ToArray();

        if (bookmarks.Length == investigation.Bookmarks!.Count)
        {
            error = "Bookmark was not found.";
            return false;
        }

        updated = investigation with
        {
            ExportedAtUtc = DateTimeOffset.UtcNow,
            Bookmarks = Sort(bookmarks),
        };

        return true;
    }

    private static IReadOnlyList<string> NormalizeRightAxisNames(
        IReadOnlyList<string>? names,
        IReadOnlyList<string> channels)
    {
        if (names is null || names.Count == 0)
            return [];

        var right = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in names)
        {
            var match = MatchChannelName(channels, name);
            if (match is null || !seen.Add(match))
                continue;
            right.Add(match);
        }

        return right;
    }

    private static IReadOnlyList<BookmarkAxisPinSnapshot> NormalizeAxisPins(
        IReadOnlyList<BookmarkAxisPinSnapshot>? pins,
        IReadOnlyList<string> channels)
    {
        if (pins is null || pins.Count == 0)
            return [];

        var normalized = new List<BookmarkAxisPinSnapshot>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var pin in pins)
        {
            var match = MatchChannelName(channels, pin.ChannelName);
            var side = pin.Side?.Trim().ToLowerInvariant();
            if (match is null || (side != "left" && side != "right") || !seen.Add(match))
                continue;
            normalized.Add(new BookmarkAxisPinSnapshot(match, side));
        }

        return normalized;
    }

    private static string? MatchChannelName(IReadOnlyList<string> channels, string? name)
    {
        if (string.IsNullOrWhiteSpace(name))
            return null;

        var trimmed = name.Trim();
        foreach (var channel in channels)
        {
            if (channel.Equals(trimmed, StringComparison.OrdinalIgnoreCase))
                return channel;
        }

        return null;
    }

    private static string? NormalizeOptionalText(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;

        return value.Trim();
    }
}