import type { Breakpoint, CompositeBreakpoint } from "../recordings/breakpointApi";
import type { InvestigationBookmark } from "./investigationTypes";

export interface DraftBookmark {
  localId: string;
  sampleSequence: number;
  timestampNanoseconds: number;
  title: string | null;
  annotation: string | null;
  createdAtUtc: string;
  modifiedAtUtc: string;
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

export interface BookmarkPersistence {
  create(
    investigationId: string,
    bookmark: DraftBookmark,
    projectId: string | null,
  ): Promise<void>;
  update(
    investigationId: string,
    bookmarkId: string,
    edit: BookmarkEdit,
    projectId: string | null,
  ): Promise<void>;
  remove(
    investigationId: string,
    bookmarkId: string,
    projectId: string | null,
  ): Promise<void>;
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

/**
 * Applies pending bookmark changes in order. A failure keeps the failed change
 * and everything after it so a retry does not duplicate work that already landed.
 */
export async function flushPendingBookmarks(
  investigationId: string,
  projectId: string | null,
  pending: PendingBookmarkChanges,
  persistence: BookmarkPersistence,
): Promise<{ pending: PendingBookmarkChanges; error: string | null }> {
  const deletes = [...pending.deletes];
  while (deletes.length > 0) {
    try {
      await persistence.remove(investigationId, deletes[0], projectId);
      deletes.shift();
    } catch (error) {
      return {
        pending: { adds: pending.adds, edits: pending.edits, deletes },
        error: error instanceof Error ? error.message : "Unable to save bookmark changes.",
      };
    }
  }

  const edits = { ...pending.edits };
  for (const bookmarkId of Object.keys(edits)) {
    try {
      await persistence.update(investigationId, bookmarkId, edits[bookmarkId], projectId);
      delete edits[bookmarkId];
    } catch (error) {
      return {
        pending: { adds: pending.adds, edits, deletes: [] },
        error: error instanceof Error ? error.message : "Unable to save bookmark changes.",
      };
    }
  }

  const adds = [...pending.adds];
  while (adds.length > 0) {
    try {
      await persistence.create(investigationId, adds[0], projectId);
      adds.shift();
    } catch (error) {
      return {
        pending: { adds, edits: {}, deletes: [] },
        error: error instanceof Error ? error.message : "Unable to save bookmark changes.",
      };
    }
  }

  return { pending: emptyPendingBookmarkChanges(), error: null };
}
