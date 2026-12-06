import type { SampleRangeItem } from "./sampleTypes";

export function formatTimestamp(
  nanoseconds: string,
  origin: "Unix" | "Elapsed" = "Unix",
): string {
  if (origin === "Elapsed") {
    return formatElapsed(nanoseconds);
  }

  try {
    // Divide before converting to Number to avoid losing nanosecond precision.
    const milliseconds = BigInt(nanoseconds) / 1_000_000n;
    const date = new Date(Number(milliseconds));
    return Number.isNaN(date.getTime()) ? nanoseconds : date.toISOString();
  } catch {
    return nanoseconds;
  }
}

export function formatSampleValue(sample: SampleRangeItem, channelId: string): string {
  const typed = sample.typedChannels?.[channelId];
  if (typed) {
    if (typed.valueType === "Missing" || typed.value === null) return "N/A";
    if (typed.valueType === "Boolean") return typed.value ? "True" : "False";
    if (typed.valueType === "Numeric") return typed.value.toLocaleString();
    return typed.value;
  }
  const numeric = sample.channels[channelId];
  return numeric == null ? "N/A" : numeric.toLocaleString();
}

export function formatElapsed(nanoseconds: string): string {
  try {
    const value = BigInt(nanoseconds);
    const negative = value < 0n;
    const magnitude = negative ? -value : value;
    const seconds = magnitude / 1_000_000_000n;
    const fraction = (magnitude % 1_000_000_000n)
      .toString()
      .padStart(9, "0")
      .replace(/0+$/, "");
    const body = fraction.length === 0
      ? seconds.toString()
      : `${seconds}.${fraction}`;
    return `${negative ? "-" : ""}${body} s`;
  } catch {
    return nanoseconds;
  }
}
