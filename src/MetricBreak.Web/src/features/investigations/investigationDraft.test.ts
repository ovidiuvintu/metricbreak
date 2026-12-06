import { describe, expect, it } from "vitest";

import type { Breakpoint, CompositeBreakpoint } from "../recordings/breakpointApi";
import type { InvestigationBookmark } from "./investigationTypes";
import {
  buildBookmarkTransaction,
  createDraftBookmark,
  hasPendingBookmarkChanges,
  mergeVisibleBookmarks,
  snapshotBreakpoints,
  suggestedInvestigationName,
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
  it("suggests an editable investigation name from the recording", () => {
    expect(suggestedInvestigationName("Pressure crossings.csv")).toBe("Pressure crossings");
    expect(suggestedInvestigationName("pump.csv")).toBe("pump");
    expect(suggestedInvestigationName("  sample.CSV  ")).toBe("sample");
    expect(suggestedInvestigationName("")).toBe("");
    expect(suggestedInvestigationName(null)).toBe("");
  });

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

    const charted = createDraftBookmark({
      sampleSequence: 9,
      timestampNanoseconds: 3,
      chart: {
        windowStart: 4,
        windowCount: 12,
        channelNames: ["Pressure"],
        rightAxisNames: ["Pressure"],
        axisPins: [{ channelName: "Pressure", side: "right" }],
      },
    });
    const transaction = buildBookmarkTransaction([], {
      adds: [charted],
      edits: {},
      deletes: [],
    });
    expect(transaction?.bookmarks[0].chart).toMatchObject({
      windowStart: 4,
      windowCount: 12,
      channelNames: ["Pressure"],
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

  it("builds one bookmark transaction that a retry can send unchanged", () => {
    const first = createDraftBookmark({ sampleSequence: 3, timestampNanoseconds: 1 });
    const second = createDraftBookmark({ sampleSequence: 8, timestampNanoseconds: 2 });
    const savedId = "6f1c1c5a-1b2d-4c3e-8f90-1a2b3c4d5e6f";
    const deletedId = "7a1c1c5a-1b2d-4c3e-8f90-1a2b3c4d5e6f";
    const pending: PendingBookmarkChanges = {
      adds: [first, second],
      edits: { [savedId]: { title: "Kept", annotation: null } },
      deletes: [deletedId],
    };
    const saved = [
      savedBookmark(savedId, 4),
      savedBookmark(deletedId, 9),
    ];

    const firstAttempt = buildBookmarkTransaction(saved, pending);
    const retry = buildBookmarkTransaction(saved, pending);

    expect(firstAttempt).toEqual(retry);
    expect(firstAttempt?.deletedBookmarkIds).toEqual([]);
    expect(firstAttempt?.bookmarks).toEqual([
      {
        bookmarkId: savedId,
        sampleSequence: 4,
        timestampNanoseconds: 4,
        title: "Kept",
        annotation: null,
      },
      {
        bookmarkId: first.localId.slice("draft:".length),
        sampleSequence: 3,
        timestampNanoseconds: 1,
        title: "Sample 3",
        annotation: null,
      },
      {
        bookmarkId: second.localId.slice("draft:".length),
        sampleSequence: 8,
        timestampNanoseconds: 2,
        title: "Sample 8",
        annotation: null,
      },
    ]);
    expect(buildBookmarkTransaction(saved, { adds: [], edits: {}, deletes: [] })).toBeNull();
  });
});
