import { describe, expect, it } from "vitest";
import type { SampleRangeItem } from "./sampleTypes";
import { buildStateTransitionRuns } from "./stateTransitionRuns";

function sample(sequence: number, value: boolean | string | null): SampleRangeItem {
  return {
    sequence,
    timestampNanoseconds: String(sequence),
    channels: {},
    typedChannels: {
      mode: value === null
        ? { valueType: "Missing", value: null }
        : typeof value === "boolean"
          ? { valueType: "Boolean", value }
          : { valueType: "Categorical", value },
    },
  };
}

describe("buildStateTransitionRuns", () => {
  it("groups repeated states and records Boolean and categorical changes", () => {
    expect(buildStateTransitionRuns([
      sample(10, false),
      sample(11, false),
      sample(12, true),
      sample(13, "Auto"),
    ], "mode")).toEqual([
      { start: 10, end: 12, value: "False", transitionFrom: null },
      { start: 12, end: 13, value: "True", transitionFrom: "False" },
      { start: 13, end: 14, value: "Auto", transitionFrom: "True" },
    ]);
  });

  it("treats missing values and sequence gaps as breaks, not transitions", () => {
    expect(buildStateTransitionRuns([
      sample(3, "Idle"),
      sample(4, null),
      sample(5, "Run"),
      sample(7, "Stop"),
    ], "mode")).toEqual([
      { start: 3, end: 4, value: "Idle", transitionFrom: null },
      { start: 5, end: 6, value: "Run", transitionFrom: null },
      { start: 7, end: 8, value: "Stop", transitionFrom: null },
    ]);
  });
});
