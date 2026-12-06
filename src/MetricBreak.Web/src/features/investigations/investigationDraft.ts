import type { Breakpoint, CompositeBreakpoint } from "../recordings/breakpointApi";
import type { BookmarkChartState, ExportBookmarkChange, InvestigationBookmark } from "./investigationTypes";

export interface DraftBookmark {
  localId: string;
  sampleSequence: number;
  timestampNanoseconds: number;
  title: string | null;
  annotation: string | null;
  createdAtUtc: string;
  modifiedAtUtc: string;
  chart?: BookmarkChartState | null;
}

export interface BookmarkEdit {
  title: string | null;
  annotation: string | null;
}

export interface PendingBookmarkChanges {
  adds: DraftBookmark[];
  edits: Record<string, BookmarkEdit>;
  deletes: string[];
}

export interface BookmarkSaveTransaction {
  bookmarks: ExportBookmarkChange[];
  deletedBookmarkIds: string[];
}

const bookmarkIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function suggestedInvestigationName(recordingName: string | null | undefined): string {
  return recordingName?.trim().replace(/\.csv$/i, "").trim() ?? "";
}

export function isDraftBookmarkId(bookmarkId: string): boolean {
  return bookmarkId.startsWith("draft:");
}

export function toTimestampNanoseconds(value: number | string): number {
  const timestamp = typeof value === "number" ? value : Number(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export function createDraftBookmark(input: {
  sampleSequence: number;
  timestampNanoseconds: number | string;
  title?: string | null;
  annotation?: string | null;
  chart?: BookmarkChartState | null;
}): DraftBookmark {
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
    chart: input.chart ?? null,
  };
}

export function hasPendingBookmarkChanges(pending: PendingBookmarkChanges): boolean {
  return pending.adds.length > 0
    || pending.deletes.length > 0
    || Object.keys(pending.edits).length > 0;
}

export function emptyPendingBookmarkChanges(): PendingBookmarkChanges {
  return { adds: [], edits: {}, deletes: [] };
}

export function mergeVisibleBookmarks(
  saved: InvestigationBookmark[],
  pending: PendingBookmarkChanges,
): InvestigationBookmark[] {
  const deleted = new Set(pending.deletes);
  const visible = saved
    .filter((bookmark) => !deleted.has(bookmark.bookmarkId))
    .map((bookmark) => {
      const edit = pending.edits[bookmark.bookmarkId];
      if (!edit) return bookmark;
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
    chart: bookmark.chart ?? null,
  }));

  return [...visible, ...added];
}

export function snapshotBreakpoints(
  breakpoints: Breakpoint[],
  compositeBreakpoints: CompositeBreakpoint[],
): string {
  const simple = [...breakpoints]
    .map((breakpoint) => ({
      breakpointId: breakpoint.breakpointId,
      channelId: breakpoint.channelId,
      operator: breakpoint.operator,
      threshold: breakpoint.threshold,
      isEnabled: breakpoint.isEnabled,
      value: breakpoint.value ?? null,
      stateful: breakpoint.stateful ?? null,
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
        stateful: condition.stateful ?? null,
      })),
    }))
    .sort((left, right) => left.breakpointId.localeCompare(right.breakpointId));

  return JSON.stringify({ breakpoints: simple, compositeBreakpoints: composite });
}

export function serverBookmarkId(localId: string): string {
  const id = localId.startsWith("draft:") ? localId.slice("draft:".length) : localId;
  if (!bookmarkIdPattern.test(id)) {
    throw new Error("Bookmark id is invalid.");
  }
  return id;
}

export function buildBookmarkTransaction(
  saved: InvestigationBookmark[],
  pending: PendingBookmarkChanges,
): BookmarkSaveTransaction | null {
  if (!hasPendingBookmarkChanges(pending)) return null;

  const bookmarks = mergeVisibleBookmarks(saved, pending).map((bookmark) => ({
    bookmarkId: serverBookmarkId(bookmark.bookmarkId),
    sampleSequence: bookmark.sampleSequence,
    timestampNanoseconds: bookmark.timestampNanoseconds,
    title: bookmark.title,
    annotation: bookmark.annotation,
    ...(bookmark.chart ? { chart: bookmark.chart } : {}),
  }));

  return { bookmarks, deletedBookmarkIds: [] };
}
