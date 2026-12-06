import { describe, expect, it } from "vitest";

import type { PrecedingChange } from "../analysis/analysisTypes";
import { hitChannelIds, selectHitChanges } from "./hitChange";

function change(channelId: string, name: string): PrecedingChange {
  return {
    channelId,
    name,
    unit: null,
    previousSequence: 14,
    eventSequence: 15,
    previous: { valueType: "Numeric", numericValue: 100, booleanValue: null, text: null },
    current: { valueType: "Numeric", numericValue: 200, booleanValue: null, text: null },
  };
}

describe("selectHitChanges", () => {
  const pressure = change("pressure", "Pressure");
  const rate = change("rate", "Rate");
  const noise = change("noise", "Noise");

  it("lists the breakpoint channel before the other watched channels and skips the rest", () => {
    expect(selectHitChanges(
      [noise, rate, pressure],
      ["pressure"],
      ["rate", "pressure"],
    ).map((item) => item.name)).toEqual(["Pressure", "Rate"]);
  });

  it("keeps a watched channel that is not the breakpoint", () => {
    expect(selectHitChanges([rate, noise], [], ["rate"]).map((item) => item.name)).toEqual(["Rate"]);
  });
});

describe("hitChannelIds", () => {
  it("keeps the hit channel and the breakpoint channels without the recording-gap id", () => {
    expect(hitChannelIds(
      "pressure",
      ["pressure", "00000000-0000-0000-0000-000000000000", "rate"],
    )).toEqual(["pressure", "rate"]);
  });
});
