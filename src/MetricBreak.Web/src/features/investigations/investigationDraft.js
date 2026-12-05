const bookmarkIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function suggestedInvestigationName(recordingName) {
    return recordingName?.trim().replace(/\.csv$/i, "").trim() ?? "";
}
export function isDraftBookmarkId(bookmarkId) {
    return bookmarkId.startsWith("draft:");
}
export function toTimestampNanoseconds(value) {
    const timestamp = typeof value === "number" ? value : Number(value);
    return Number.isFinite(timestamp) ? timestamp : 0;
}
export function createDraftBookmark(input) {
    const now = new Date().toISOString();
    const title = input.title?.trim() || `Sample ${input.sampleSequence.toLocaleString()}`;
    const annotation = input.annotation?.trim() || null;
    return {
        localId: `draft:${crypto.randomUUID()}`,
        sampleSequence: input.sampleSequence,
        timestampNanoseconds: toTimestampNanoseconds(input.timestampNanoseconds),
        title,
        annotation,
        createdAtUtc: now,
        modifiedAtUtc: now,
    };
}
export function hasPendingBookmarkChanges(pending) {
    return pending.adds.length > 0
        || pending.deletes.length > 0
        || Object.keys(pending.edits).length > 0;
}
export function emptyPendingBookmarkChanges() {
    return { adds: [], edits: {}, deletes: [] };
}
export function mergeVisibleBookmarks(saved, pending) {
    const deleted = new Set(pending.deletes);
    const visible = saved
        .filter((bookmark) => !deleted.has(bookmark.bookmarkId))
        .map((bookmark) => {
        const edit = pending.edits[bookmark.bookmarkId];
        if (!edit)
            return bookmark;
        return {
            ...bookmark,
            title: edit.title,
            annotation: edit.annotation,
        };
    });
    const added = pending.adds.map((bookmark) => ({
        bookmarkId: bookmark.localId,
        investigationId: "",
        sampleSequence: bookmark.sampleSequence,
        timestampNanoseconds: bookmark.timestampNanoseconds,
        title: bookmark.title,
        annotation: bookmark.annotation,
        createdAtUtc: bookmark.createdAtUtc,
        modifiedAtUtc: bookmark.modifiedAtUtc,
    }));
    return [...visible, ...added];
}
export function snapshotBreakpoints(breakpoints, compositeBreakpoints) {
    const simple = [...breakpoints]
        .map((breakpoint) => ({
        breakpointId: breakpoint.breakpointId,
        channelId: breakpoint.channelId,
        operator: breakpoint.operator,
        threshold: breakpoint.threshold,
        isEnabled: breakpoint.isEnabled,
        value: breakpoint.value ?? null,
    }))
        .sort((left, right) => left.breakpointId.localeCompare(right.breakpointId));
    const composite = [...compositeBreakpoints]
        .map((breakpoint) => ({
        breakpointId: breakpoint.breakpointId,
        isEnabled: breakpoint.isEnabled,
        logicalOperator: breakpoint.logicalOperator,
        conditions: breakpoint.conditions.map((condition) => ({
            channelId: condition.channelId,
            operator: condition.operator,
            threshold: condition.threshold,
            value: condition.value ?? null,
        })),
    }))
        .sort((left, right) => left.breakpointId.localeCompare(right.breakpointId));
    return JSON.stringify({ breakpoints: simple, compositeBreakpoints: composite });
}
export function serverBookmarkId(localId) {
    const id = localId.startsWith("draft:") ? localId.slice("draft:".length) : localId;
    if (!bookmarkIdPattern.test(id)) {
        throw new Error("Bookmark id is invalid.");
    }
    return id;
}
export function buildBookmarkTransaction(saved, pending) {
    if (!hasPendingBookmarkChanges(pending))
        return null;
    const bookmarks = mergeVisibleBookmarks(saved, pending).map((bookmark) => ({
        bookmarkId: serverBookmarkId(bookmark.bookmarkId),
        sampleSequence: bookmark.sampleSequence,
        timestampNanoseconds: bookmark.timestampNanoseconds,
        title: bookmark.title,
        annotation: bookmark.annotation,
    }));
    return { bookmarks, deletedBookmarkIds: [] };
}
