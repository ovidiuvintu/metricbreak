import { describe, expect, it } from "vitest";

import type { Breakpoint, CompositeBreakpoint } from "../recordings/breakpointApi";
import type { InvestigationBookmark } from "./investigationTypes";
import {
  createDraftBookmark,
  flushPendingBookmarks,
  hasPendingBookmarkChanges,
  mergeVisibleBookmarks,
  snapshotBreakpoints,
  type BookmarkPersistence,
  type PendingBookmarkChanges,
} from "./investigationDraft";

function savedBookmark(id: string, sequence: number): InvestigationBookmark {
  return {
    bookmarkId: id,
    investigationId: "inv-1",
    sampleSequence: sequence,
    timestampNanoseconds: sequence,
    title: `Sample ${sequence}`,
    annotation: null,
    createdAtUtc: "2026-01-01T00:00:00.000Z",
    modifiedAtUtc: "2026-01-01T00:00:00.000Z",
  };
}

describe("investigation draft", () => {
  it("keeps new bookmarks local until they are merged for display", () => {
    const draft = createDraftBookmark({
      sampleSequence: 12,
      timestampNanoseconds: "4400",
      annotation: "pressure spike",
    });

    const visible = mergeVisibleBookmarks([savedBookmark("saved-1", 4)], {
      adds: [draft],
      edits: { "saved-1": { title: "Renamed", annotation: "note" } },
      deletes: [],
    });

    expect(visible.map((bookmark) => bookmark.sampleSequence)).toEqual([4, 12]);
    expect(visible[0]).toMatchObject({ title: "Renamed", annotation: "note" });
    expect(visible[1]).toMatchObject({
      bookmarkId: draft.localId,
      title: "Sample 12",
      annotation: "pressure spike",
      timestampNanoseconds: 4400,
    });
    expect(hasPendingBookmarkChanges({ adds: [draft], edits: {}, deletes: [] })).toBe(true);
  });

  it("hides deleted bookmarks and treats breakpoint order as the same snapshot", () => {
    const visible = mergeVisibleBookmarks(
      [savedBookmark("saved-1", 4), savedBookmark("saved-2", 9)],
      { adds: [], edits: {}, deletes: ["saved-2"] },
    );
    expect(visible.map((bookmark) => bookmark.bookmarkId)).toEqual(["saved-1"]);

    const first: Breakpoint = {
      breakpointId: "b",
      channelId: "ch",
      operator: "GreaterThan",
      threshold: 10,
      isEnabled: true,
    };
    const second: Breakpoint = {
      breakpointId: "a",
      channelId: "ch",
      operator: "LessThan",
      threshold: 2,
      isEnabled: false,
    };
    const composite: CompositeBreakpoint[] = [];
    expect(snapshotBreakpoints([first, second], composite))
      .toBe(snapshotBreakpoints([second, first], composite));
  });

  it("retries a failed flush as one investigation without repeating completed bookmark writes", async () => {
    const calls: string[] = [];
    let failCreates = true;
    const persistence: BookmarkPersistence = {
      async remove(_investigationId, bookmarkId) {
        calls.push(`delete:${bookmarkId}`);
      },
      async update(_investigationId, bookmarkId) {
        calls.push(`update:${bookmarkId}`);
      },
      async create(_investigationId, bookmark) {
        calls.push(`create:${bookmark.sampleSequence}`);
        if (failCreates && bookmark.sampleSequence === 8) {
          throw new Error("disk full");
        }
      },
    };

    const first = createDraftBookmark({ sampleSequence: 3, timestampNanoseconds: 1 });
    const second = createDraftBookmark({ sampleSequence: 8, timestampNanoseconds: 2 });
    const pending: PendingBookmarkChanges = {
      adds: [first, second],
      edits: { "saved-1": { title: "Kept", annotation: null } },
      deletes: ["saved-2"],
    };

    const failed = await flushPendingBookmarks("inv-1", null, pending, persistence);
    expect(failed.error).toBe("disk full");
    expect(failed.pending.deletes).toEqual([]);
    expect(failed.pending.edits).toEqual({});
    expect(failed.pending.adds.map((bookmark) => bookmark.sampleSequence)).toEqual([8]);

    failCreates = false;
    const retried = await flushPendingBookmarks("inv-1", null, failed.pending, persistence);
    expect(retried.error).toBeNull();
    expect(hasPendingBookmarkChanges(retried.pending)).toBe(false);
    expect(calls).toEqual([
      "delete:saved-2",
      "update:saved-1",
      "create:3",
      "create:8",
      "create:8",
    ]);
  });
});
