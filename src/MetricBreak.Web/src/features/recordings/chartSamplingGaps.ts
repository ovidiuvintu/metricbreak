import type { RecordingDiscontinuity } from "./sampleTypes";
import { formatTimestamp } from "./recordingChartFormatting";

export interface ChartSamplingGap extends Omit<RecordingDiscontinuity, "previousSequence" | "nextSequence"> {
  beforeSequence: number;
  afterSequence: number;
}

export function mapRecordingDiscontinuities(boundaries: RecordingDiscontinuity[]): ChartSamplingGap[] {
  return boundaries.map(({ previousSequence, nextSequence, ...evidence }) => ({
    ...evidence, beforeSequence: previousSequence, afterSequence: nextSequence,
  }));
}

/** Separators are chart coordinates only, never recording samples or replay positions. */
export function recordingSeriesPoints(
  samples: Array<{ sequence: number; value: number | null }>,
  gaps: ChartSamplingGap[],
): Array<[number, number | null]> {
  const points: Array<[number, number | null]> = [];
  let boundary = 0;
  let previous = samples[0]?.sequence ?? 0;
  for (const sample of samples) {
    while (boundary < gaps.length && gaps[boundary].afterSequence <= sample.sequence) {
      const gap = gaps[boundary++];
      if (gap.afterSequence >= previous) points.push([gap.beforeSequence + 0.5, null]);
    }
    points.push([sample.sequence, sample.value !== null && Number.isFinite(sample.value) ? sample.value : null]);
    previous = sample.sequence;
  }
  return points;
}

export function recordingGapDescription(gap: ChartSamplingGap, origin: "Unix" | "Elapsed"): string {
  return [
    gap.classification === "RecordingGap" ? `Recording gap: ${formatGapDuration(gap.observedIntervalNanoseconds)} elapsed` : "Backward timestamp discontinuity",
    `Previous sample: ${gap.beforeSequence} · ${formatTimestamp(gap.previousTimestampNanoseconds, origin)} (${gap.previousTimestampNanoseconds} ns)`,
    `Next sample: ${gap.afterSequence} · ${formatTimestamp(gap.nextTimestampNanoseconds, origin)} (${gap.nextTimestampNanoseconds} ns)`,
    `Observed interval: ${gap.observedIntervalNanoseconds} ns`,
    ...(gap.expectedIntervalNanoseconds === null ? [] : [`Representative cadence: ${formatGapDuration(gap.expectedIntervalNanoseconds)} (${gap.expectedIntervalNanoseconds} ns)`]),
    ...(gap.estimatedExcessIntervalNanoseconds === null ? [] : [`Estimated excess interval: ${formatGapDuration(gap.estimatedExcessIntervalNanoseconds)} (${gap.estimatedExcessIntervalNanoseconds} ns)`]),
    "No recorded observations exist between these adjacent samples. Elapsed time is not represented proportionally on the sequence-based chart.",
  ].join("\n");
}

export function formatGapDuration(nanoseconds: string): string {
  const seconds = Math.abs(Number(nanoseconds)) / 1_000_000_000;
  if (seconds < 1) return `${Number(seconds.toPrecision(4))}s`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const remainder = Number((seconds % 60).toFixed(3));
  return [hours ? `${hours}h` : "", minutes ? `${minutes}m` : "", remainder ? `${remainder}s` : ""]
    .filter(Boolean).join(" ") || "0s";
}
