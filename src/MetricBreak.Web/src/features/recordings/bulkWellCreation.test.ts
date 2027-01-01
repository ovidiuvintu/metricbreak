import { describe, expect, it } from "vitest";
import type { WellMatchResult } from "./recordingTypes";
import { groupNewWells, newWellError, reviewedWellIdentity } from "./bulkWellCreation";

const unmatched = (detectedWellName: string | null, normalizedApiUwi: string | null): WellMatchResult => ({
  status: "NoMatch", detectedWellName, normalizedApiUwi, suggestedWell: null, candidates: [], issues: [],
});

describe("bulk well identity review", () => {
  it("groups normalized names, complete identities and uniquely compatible partial identities", () => {
    const groups = groupNewWells([
      unmatched("Falcon 61H", null),
      unmatched("  FALCON   61H ", "42999000061"),
      unmatched(null, "42999000061"),
      unmatched("Falcon 61H", "42999000061"),
      unmatched("Other 2H", null),
      { ...unmatched("Falcon 61H", "42999000061"), status: "ReviewRequired" },
      null,
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ apiUwi: "42999000061", rowIndexes: [0, 1, 2, 3], conflicting: false });
    expect(groups[1]).toMatchObject({ wellName: "Other 2H", rowIndexes: [4], conflicting: false });
  });

  it.each([
    [unmatched("Falcon", "42999000061"), unmatched("Falcon", "42999000062")],
    [unmatched("Falcon", "42999000061"), unmatched("Other", "42999000061")],
  ])("never merges contradictory identities", (first, second) => {
    const groups = groupNewWells([first, second, unmatched("Falcon", null)]);
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.every(group => group.conflicting)).toBe(true);
  });

  it("does not offer new wells for invalid or non-NoMatch metadata", () => {
    expect(groupNewWells([
      unmatched(null, null), unmatched(null, "123"), null,
      ...(["Matched", "Ambiguous", "ReviewRequired", "Unavailable", "Unassigned"] as const)
        .map(status => ({ ...unmatched("Falcon", null), status })),
    ])).toEqual([]);
  });

  it("validates a missing name, optional API, protected source fields and catalog/plan duplicates", () => {
    const groups = groupNewWells([unmatched(null, "42999000061"), unmatched("Other", null)]);
    const group = groups[0];
    const check = (name: string, api: string) =>
      newWellError(group, reviewedWellIdentity(name, api), api, [], groups, {});
    expect(check("", "42999000061")).toMatch(/valid well name/);
    expect(check("CON", "42999000061")).toMatch(/valid well name/);
    expect(check("Falcon", "42-999-000061")).toBe("");
    expect(check("Falcon", "123")).toMatch(/10 to 14 digits/);
    expect(check("Falcon", "42999000062")).toMatch(/preserve/);
    expect(check("Other", "42999000061")).toMatch(/Other selected CSVs/);
    const identity = reviewedWellIdentity("Falcon", "42999000061");
    expect(newWellError(group, identity, identity.apiUwi!, [
      { ...identity, projectId: "well", rootPath: "C:/well" },
    ], groups, {})).toMatch(/existing well/);
    expect(newWellError(group, identity, identity.apiUwi!, [], groups,
      { "other-plan": identity })).toMatch(/Another confirmed/);
  });
});
