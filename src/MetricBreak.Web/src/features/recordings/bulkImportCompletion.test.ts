import { describe, expect, it } from "vitest";
import { bulkImportNoticeText, summarizeBulkImport } from "./bulkImportCompletion";

const well = { projectId: "a", wellName: "Falcon 61H", apiUwi: null, rootPath: "C:/wells/Falcon" };

describe("bulk import completion", () => {
  it("summarizes confirmed assignments, unassigned recordings and partial failures separately", () => {
    const summary = summarizeBulkImport([
      { name: "first.csv", status: "imported", destination: "well", well, detail: "" },
      { name: "second.csv", status: "imported", destination: "well", well, detail: "" },
      { name: "third.csv", status: "imported", destination: "unconfirmed", well, detail: "" },
      { name: "fourth.csv", status: "imported", destination: "unassigned", detail: "" },
      { name: "fifth.csv", status: "failed", detail: "" },
      { name: "sixth.csv", status: "skipped", detail: "" },
    ]);
    expect(summary).toEqual({ imported: 4, assigned: 2, unassigned: 1, unconfirmed: 1, failed: 1, skipped: 1, wells: [{ well, count: 2 }] });
    expect(bulkImportNoticeText(summary)).toBe("4 treatments imported. 2 assigned to Falcon 61H · 1 unassigned · 1 assignment unconfirmed · 1 skipped · 1 failed.");
  });

  it("does not invent a destination when an assignment is unconfirmed", () => {
    const summary = summarizeBulkImport([{ name: "first.csv", status: "imported", destination: "unconfirmed", well, detail: "" }]);
    expect(summary.wells).toEqual([]);
    expect(bulkImportNoticeText(summary)).toBe("1 treatment imported. 1 assignment unconfirmed.");
  });
});
