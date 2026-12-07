import type { SessionState } from "../recordings/sessionTypes";

export type CadenceUnit = "s" | "ms" | "min";

export function formatMeasure(value: number): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

export function formatOptional(value: number | null): string {
  return value == null ? "—" : formatMeasure(value);
}

export function cadenceToNanoseconds(input: string, unit: CadenceUnit): string | null {
  const value = Number(input);
  if (!Number.isFinite(value) || value <= 0) return null;
  const scale = unit === "ms" ? 1_000_000 : unit === "min" ? 60_000_000_000 : 1_000_000_000;
  const nanoseconds = Math.round(value * scale);
  if (!Number.isSafeInteger(nanoseconds) || nanoseconds <= 0) return null;
  return String(nanoseconds);
}

export function durationBetween(start: string, end: string): string {
  try {
    return (BigInt(end) - BigInt(start)).toString();
  } catch {
    return "0";
  }
}

export function formatDuration(nanoseconds: string | null): string {
  if (nanoseconds == null) return "—";
  let value: bigint;
  try {
    value = BigInt(nanoseconds);
  } catch {
    return nanoseconds;
  }

  const sign = value < 0n ? "-" : "";
  const magnitude = value < 0n ? -value : value;
  const seconds = magnitude / 1_000_000_000n;
  const remainder = magnitude % 1_000_000_000n;

  if (seconds === 0n) {
    const milliseconds = remainder / 1_000_000n;
    if (milliseconds === 0n) return `${sign}${remainder.toString()} ns`;
    return `${sign}${milliseconds.toString()} ms`;
  }

  if (seconds < 60n) {
    if (remainder === 0n) return `${sign}${seconds.toString()} s`;
    const milliseconds = (remainder / 1_000_000n).toString().padStart(3, "0").replace(/0+$/, "");
    return `${sign}${seconds.toString()}.${milliseconds} s`;
  }

  const minutes = seconds / 60n;
  const leftoverSeconds = seconds % 60n;
  if (minutes < 60n) {
    return leftoverSeconds === 0n
      ? `${sign}${minutes.toString()} min`
      : `${sign}${minutes.toString()} min ${leftoverSeconds.toString()} s`;
  }

  const hours = minutes / 60n;
  const leftoverMinutes = minutes % 60n;
  return leftoverMinutes === 0n
    ? `${sign}${hours.toString()} h`
    : `${sign}${hours.toString()} h ${leftoverMinutes.toString()} min`;
}

export function formatTimestamp(nanoseconds: string, origin: SessionState["timestampOrigin"]): string {
  try {
    const value = BigInt(nanoseconds);
    if (origin === "Elapsed") {
      const negative = value < 0n;
      const magnitude = negative ? -value : value;
      const seconds = magnitude / 1_000_000_000n;
      const fraction = (magnitude % 1_000_000_000n)
        .toString()
        .padStart(9, "0")
        .replace(/0+$/, "");
      const body = fraction.length === 0 ? seconds.toString() : `${seconds}.${fraction}`;
      return `${negative ? "-" : ""}${body} s`;
    }

    const date = new Date(Number(value / 1_000_000n));
    return Number.isNaN(date.getTime()) ? nanoseconds : date.toISOString();
  } catch {
    return nanoseconds;
  }
}
