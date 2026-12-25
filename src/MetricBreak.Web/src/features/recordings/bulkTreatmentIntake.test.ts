import { describe, expect, it } from "vitest";
import { bulkIntakeLimitError, collectCsvFiles, headerSignature, MAX_BULK_CSV_FILES } from "./bulkTreatmentIntake";

describe("bulk treatment intake helpers", () => {
  it("keeps CSV files in natural name order and skips other files", () => {
    const files = [
      new File(["a"], "Treatment10.csv", { type: "text/csv" }),
      new File(["b"], "notes.txt", { type: "text/plain" }),
      new File(["c"], "Treatment2.csv", { type: "text/csv" }),
      new File(["d"], ".hidden.csv", { type: "text/csv" }),
    ];
    const collected = collectCsvFiles(files);
    expect(collected.csvFiles.map(file => file.name)).toEqual(["Treatment2.csv", "Treatment10.csv"]);
    expect(collected.skipped).toEqual(["notes.txt", ".hidden.csv"]);
  });

  it("treats ordered names and declared units as the mapping signature", () => {
    expect(headerSignature([
      { index: 0, name: "Timestamp", unit: null },
      { index: 1, name: "Pressure", unit: "psi" },
    ])).toBe(headerSignature([
      { index: 0, name: "Timestamp", unit: null },
      { index: 1, name: "Pressure", unit: "psi" },
    ]));
    expect(headerSignature([{ index: 0, name: "Pressure", unit: "psi" }]))
      .not.toBe(headerSignature([{ index: 0, name: "Pressure", unit: "kPa" }]));
  });

  it("bounds an intake batch", () => {
    expect(bulkIntakeLimitError(0)).toMatch(/at least one/);
    expect(bulkIntakeLimitError(MAX_BULK_CSV_FILES)).toBeNull();
    expect(bulkIntakeLimitError(MAX_BULK_CSV_FILES + 1)).toMatch(/At most/);
  });
});
