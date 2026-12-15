import type { TypedChannelValues } from "./typedChannelTypes";

export interface SampleRangeItem {
  sequence: number;
  timestampNanoseconds: string;
  channels: Record<string, number | null>;
  typedChannels?: TypedChannelValues;
}

export interface RecordingDiscontinuity {
  classification: "RecordingGap" | "BackwardTimestamp";
  previousSequence: number;
  nextSequence: number;
  previousTimestampNanoseconds: string;
  nextTimestampNanoseconds: string;
  observedIntervalNanoseconds: string;
  expectedIntervalNanoseconds: string | null;
  estimatedExcessIntervalNanoseconds: string | null;
}

export interface SampleRangeResponse {
  sessionId: string;
  start: number;
  count: number;
  totalSamples: number;
  samples: SampleRangeItem[];
  discontinuities?: RecordingDiscontinuity[];
}
