import { describe, expect, it } from "vitest";
import { cadenceToNanoseconds, durationBetween, formatDuration, formatTimestamp } from "./analysisFormatting";

describe("analysisFormatting", () => {
  it("converts cadence units and rejects invalid or unsafe intervals", () => {
    expect(cadenceToNanoseconds("0.5", "s")).toBe("500000000");
    expect(cadenceToNanoseconds("2", "ms")).toBe("2000000");
    expect(cadenceToNanoseconds("1", "min")).toBe("60000000000");
    for (const input of ["", "0", "-1", "abc", "Infinity", "100000000"]) {
      expect(cadenceToNanoseconds(input, "s")).toBeNull();
    }
  });

  it("preserves nanosecond precision when formatting timestamps", () => {
    expect(formatTimestamp("1234567890123456789", "Elapsed")).toBe("1234567890.123456789 s");
    expect(formatTimestamp("-1500000000", "Elapsed")).toBe("-1.5 s");
    expect(formatTimestamp("0", "Unix")).toBe("1970-01-01T00:00:00.000Z");
    expect(formatTimestamp("invalid", "Elapsed")).toBe("invalid");
    expect(durationBetween("1234567890123456789", "1234567890123456799")).toBe("10");
  });

  it("preserves duration units and missing or malformed values", () => {
    expect(formatDuration("42")).toBe("42 ns");
    expect(formatDuration("2000000")).toBe("2 ms");
    expect(formatDuration("-1250000000")).toBe("-1.25 s");
    expect(formatDuration("61000000000")).toBe("1 min 1 s");
    expect(formatDuration("3660000000000")).toBe("1 h 1 min");
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration("invalid")).toBe("invalid");
  });
});
