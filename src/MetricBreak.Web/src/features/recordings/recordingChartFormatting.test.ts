import { describe, expect, it } from "vitest";
import { formatSampleValue } from "./recordingChartFormatting";
import type { SampleRangeItem } from "./sampleTypes";

describe("recorded value inspection", () => {
  it("reports the current sample's missing value without borrowing the previous observation", () => {
    const before: SampleRangeItem = { sequence: 10, timestampNanoseconds: "0", channels: { pressure: 8100, flow: 20 } };
    const missing: SampleRangeItem = { sequence: 11, timestampNanoseconds: "1000000000", channels: { pressure: null, flow: 21 } };
    expect(formatSampleValue(before, "pressure")).not.toBe("N/A");
    expect(formatSampleValue(missing, "pressure")).toBe("N/A");
    expect(formatSampleValue(missing, "flow")).toBe("21");
    expect(formatSampleValue({ ...missing, channels: { pressure: 0 } }, "pressure")).toBe("0");
  });

  it("honors typed missing/nonfinite API values instead of a stale numeric projection", () => {
    const sample: SampleRangeItem = { sequence: 12, timestampNanoseconds: "61000000000", channels: { pressure: 8100 },
      typedChannels: { pressure: { valueType: "Missing", value: null } } };
    expect(formatSampleValue(sample, "pressure")).toBe("N/A");
    expect(formatSampleValue({ ...sample, typedChannels: { pressure: { valueType: "Numeric", value: null } } }, "pressure")).toBe("N/A");
  });
});
