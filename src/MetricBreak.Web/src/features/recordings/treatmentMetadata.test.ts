import { describe, expect, it } from "vitest";
import { createTreatmentMetadata, updateTreatmentMetadata } from "./treatmentMetadata";

describe("treatment metadata", () => {
  it("detects treatment, stage and API/UWI from a filename", () => {
    const metadata = createTreatmentMetadata("Stage 14 - Treatment API 42-123-456.csv", "ABC Well");
    expect(metadata.treatmentName).toBe("Stage 14");
    expect(metadata.stageNumber).toBe("14");
    expect(metadata.apiUwi).toBe("42-123-456");
    expect(metadata.wellName).toBe("ABC Well");
    expect(metadata.detectionSource).toBe("Filename");
  });

  it("updates only the selected file and preserves other metadata", () => {
    const rows = [
      createTreatmentMetadata("Stage-1.csv", "ABC Well"),
      createTreatmentMetadata("Stage-2.csv", "ABC Well"),
    ];
    const updated = updateTreatmentMetadata(rows, "Stage-2.csv", { included: false, stageNumber: "02" });
    expect(updated[0].included).toBe(true);
    expect(updated[1]).toEqual(expect.objectContaining({ included: false, stageNumber: "02" }));
  });
});
