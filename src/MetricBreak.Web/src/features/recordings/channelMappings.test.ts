import { describe, expect, it } from "vitest";
import { effectiveChannelMappings, mappedChannelNames, mappingValidationError } from "./channelMappings";

const columns = [
  { index: 0, name: "time" },
  { index: 1, name: "TR_PRESS", unit: "psi" },
  { index: 2, name: "Rate" },
];
const pressure = { sourceName: "TR_PRESS", sourceUnit: "psi", name: "Pressure", unit: "kPa" };

describe("canonical CSV mapping", () => {
  it("uses canonical names for presets and calculations without changing column identity", () => {
    expect(mappedChannelNames(columns, 0, [pressure])).toEqual(["Pressure", "Rate"]);
    expect(effectiveChannelMappings([{ ...pressure, name: "TR_PRESS", unit: "psi" }])).toEqual([]);
    expect(mappingValidationError(columns, 0, [pressure])).toBe("");
  });
  it("rejects a duplicate name and an unconfirmed source unit", () => {
    expect(mappingValidationError(columns, 0, [{ ...pressure, name: "rate" }])).toContain("unique");
    expect(mappingValidationError(columns, 0, [{ sourceName: "Rate", sourceUnit: null, name: "Slurry rate", unit: "bbl/min" }])).toContain("actual and target units");
  });
});
