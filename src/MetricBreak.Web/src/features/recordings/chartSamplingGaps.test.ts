import { describe, expect, it } from "vitest";
import { formatGapDuration, mapRecordingDiscontinuities, recordingGapDescription, recordingSeriesPoints } from "./chartSamplingGaps";

const metadata = {
  classification: "RecordingGap" as const, previousSequence: 102, nextSequence: 103,
  previousTimestampNanoseconds: "1795341602000000000", nextTimestampNanoseconds: "1795341903000000000",
  observedIntervalNanoseconds: "301000000000", expectedIntervalNanoseconds: "1000000000",
  estimatedExcessIntervalNanoseconds: "300000000000",
};

describe("authoritative chart discontinuities", () => {
  it("maps exact evidence without manufacturing sample identities", () => {
    const [gap] = mapRecordingDiscontinuities([metadata]);
    expect(gap).toEqual({ classification: "RecordingGap", beforeSequence: 102, afterSequence: 103,
      previousTimestampNanoseconds: metadata.previousTimestampNanoseconds, nextTimestampNanoseconds: metadata.nextTimestampNanoseconds,
      observedIntervalNanoseconds: "301000000000", expectedIntervalNanoseconds: "1000000000", estimatedExcessIntervalNanoseconds: "300000000000" });
    expect(metadata.previousSequence).toBe(102);
  });

  it("preserves endpoints and breaks even downsampled segments crossing multiple gaps", () => {
    const gaps = mapRecordingDiscontinuities([metadata, { ...metadata, previousSequence: 105, nextSequence: 106 }]);
    const samples = [{ sequence: 100, value: 10 }, { sequence: 110, value: 20 }];
    expect(recordingSeriesPoints(samples, gaps)).toEqual([[100, 10], [102.5, null], [105.5, null], [110, 20]]);
    expect(samples).toEqual([{ sequence: 100, value: 10 }, { sequence: 110, value: 20 }]);
  });

  it("does not classify downsampling as missing observations and preserves null/nonfinite values", () => {
    expect(recordingSeriesPoints([{ sequence: 1, value: 7 }, { sequence: 1000, value: 8 }], [])).toEqual([[1, 7], [1000, 8]]);
    expect(recordingSeriesPoints([{ sequence: 1, value: null }, { sequence: 2, value: NaN }, { sequence: 3, value: 9 }], [])).toEqual([[1, null], [2, null], [3, 9]]);
  });

  it("retains boundaries on a page edge without requiring a neighboring observation", () => {
    const gaps = mapRecordingDiscontinuities([metadata]);
    expect(recordingSeriesPoints([{ sequence: 103, value: 8 }], gaps)).toEqual([[102.5, null], [103, 8]]);
    expect(recordingSeriesPoints([{ sequence: 102, value: 7 }], gaps)).toEqual([[102, 7]]);
    expect(recordingSeriesPoints([], gaps)).toEqual([]);
  });

  it.each([["301000000000", "5m 1s"], ["61000000000", "1m 1s"], ["8100000000000", "2h 15m"], ["1.5", "1.5e-9s"]])("formats decimal nanoseconds %s as elapsed duration", (value, label) => {
    expect(formatGapDuration(value)).toBe(label);
  });

  it("distinguishes elapsed interval, cadence and estimated excess with exact evidence", () => {
    const text = recordingGapDescription(mapRecordingDiscontinuities([metadata])[0], "Unix");
    expect(text).toContain("Recording gap: 5m 1s elapsed");
    expect(text).toContain("Previous sample: 102");
    expect(text).toContain("Next sample: 103");
    expect(text).toContain("Representative cadence: 1s");
    expect(text).toContain("Estimated excess interval: 5m");
    expect(text).toContain("not represented proportionally");
  });
});
