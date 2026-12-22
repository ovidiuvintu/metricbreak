import { describe, expect, it } from "vitest";
import { resolveSavedChannelIds } from "../investigations/resolveSavedChannelIds";
import {
  axisPinsFromSavedLayout,
  resolveEffectiveRightAxisIds,
  suggestRightAxisChannelIds,
} from "./chartAxisAssignment";
import type { SampleRangeItem } from "./sampleTypes";

const channels = [
  { channelId: "pressure", name: "Treating_Pressure_psi", unit: "psi" },
  { channelId: "wellhead", name: "Wellhead_Pressure_psi", unit: "psi" },
  { channelId: "rate", name: "Slurry_Rate_bpm", unit: "bbl/min" },
  { channelId: "target", name: "Slurry_Rate_Target_bpm", unit: "bbl/min" },
  { channelId: "proppant", name: "Bottomhole_Proppant_ppg", unit: "ppg" },
  { channelId: "hidden", name: "Other", unit: null },
];
const selectedNames = channels.slice(0, 5).map(channel => channel.name);
const savedRightNames = selectedNames.slice(2);
const samples: SampleRangeItem[] = [
  { sequence: 0, timestampNanoseconds: "0", channels: { pressure: 160, wellhead: 60, rate: 0, target: 0, proppant: 0 } },
  { sequence: 1, timestampNanoseconds: "1000000000", channels: { pressure: 8500, wellhead: 8400, rate: 80, target: 80, proppant: 2.8 } },
];

describe("restored chart axis assignments", () => {
  it("preserves the advanced treatment's saved two-axis split even after channel IDs change", () => {
    const selected = resolveSavedChannelIds(channels, selectedNames, ["old-pressure", "old-rate"]);
    const right = resolveSavedChannelIds(channels, savedRightNames, ["old-rate"]);
    expect(selected).toEqual(["pressure", "wellhead", "rate", "target", "proppant"]);
    expect(right).toEqual(["rate", "target", "proppant"]);
    const suggested = suggestRightAxisChannelIds(channels, selected!, samples);
    // The default suggestion would put pressure on the right. Restoring only
    // the saved right pins previously left no series on the left.
    expect(suggested).toContain("pressure");
    const pins = axisPinsFromSavedLayout(selected, right);
    expect(pins).toEqual({ pressure: "left", wellhead: "left", rate: "right", target: "right", proppant: "right" });
    expect(resolveEffectiveRightAxisIds(suggested, selected!, pins).sort()).toEqual(["proppant", "rate", "target"]);
    expect(resolveEffectiveRightAxisIds(["pressure", "wellhead", "target"], selected!, pins).sort())
      .toEqual(["proppant", "rate", "target"]);
  });

  it("restores a saved single-axis layout instead of auto-moving one series", () => {
    const selected = ["pressure", "rate"];
    const pins = axisPinsFromSavedLayout(selected, []);
    expect(pins).toEqual({ pressure: "left", rate: "left" });
    expect(resolveEffectiveRightAxisIds(["pressure"], selected, pins)).toEqual([]);
  });

  it("ignores hidden saved right channels and preserves deliberate all-right layouts", () => {
    expect(axisPinsFromSavedLayout(["rate"], ["rate", "hidden"])).toEqual({ rate: "right" });
    expect(axisPinsFromSavedLayout(["pressure", "rate"], ["pressure", "rate"]))
      .toEqual({ pressure: "right", rate: "right" });
  });

  it("does not pin axes when the saved selection or right axis cannot be resolved", () => {
    expect(axisPinsFromSavedLayout(null, ["rate"])).toEqual({});
    expect(axisPinsFromSavedLayout(["pressure", "rate"], null)).toEqual({});
  });
});
