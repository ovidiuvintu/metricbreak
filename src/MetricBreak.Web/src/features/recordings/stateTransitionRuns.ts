import type { SampleRangeItem } from "./sampleTypes";

export interface StateTransitionRun {
  start: number;
  end: number;
  value: string;
  transitionFrom: string | null;
}

function stateValue(sample: SampleRangeItem, channelId: string): string | null {
  const value = sample.typedChannels?.[channelId];
  if (!value || value.value === null) return null;
  if (value.valueType === "Boolean") return value.value ? "True" : "False";
  if (value.valueType === "Categorical") return value.value;
  return null;
}

export function buildStateTransitionRuns(
  samples: SampleRangeItem[],
  channelId: string,
): StateTransitionRun[] {
  const runs: StateTransitionRun[] = [];
  let current: StateTransitionRun | null = null;
  let previousSequence = -1;

  const flush = () => {
    if (current) runs.push(current);
    current = null;
  };

  for (const sample of samples) {
    const value = stateValue(sample, channelId);
    if (value === null) {
      flush();
      previousSequence = sample.sequence;
      continue;
    }

    if (current && previousSequence !== sample.sequence - 1) flush();

    if (!current) {
      current = {
        start: sample.sequence,
        end: sample.sequence + 1,
        value,
        transitionFrom: null,
      };
    } else if (current.value !== value) {
      const previousValue: string | null = previousSequence === sample.sequence - 1
        ? current.value
        : null;
      flush();
      current = {
        start: sample.sequence,
        end: sample.sequence + 1,
        value,
        transitionFrom: previousValue,
      };
    } else {
      current.end = sample.sequence + 1;
    }
    previousSequence = sample.sequence;
  }

  flush();
  return runs;
}
