import type { CsvChannelMapping } from "./channelMappings";
import type { CalculatedChannel } from "./calculatedChannels";

export type ChannelValueType = "Numeric" | "Boolean" | "Categorical";

export interface ChannelMetadata {
  channelId: string;
  name: string;
  unit: string | null;
  valueType?: ChannelValueType;
  calculation?: CalculatedChannel | null;
  sourceMapping?: CsvChannelMapping | null;
}

/** Presentation only: preserve the original unit for import, calculations and rules. */
export function formatChannelUnit(unit: string | null | undefined): { label: string; title: string } {
  const recordedUnit = unit?.trim();
  // Missing metadata is not evidence of a dimensionless measurement.
  if (!recordedUnit) return { label: "—", title: "No unit specified" };

  const label = ["count", "1", "unitless", "dimensionless"].includes(recordedUnit.toLowerCase())
    ? "unitless"
    : recordedUnit;
  return {
    label,
    title: `Recorded unit: ${recordedUnit}`,
  };
}

export interface ChannelExtent {
  minimum: number;
  maximum: number;
}

export function formatChannelExtent(extent: ChannelExtent | undefined): string | null {
  if (!extent || !Number.isFinite(extent.minimum) || !Number.isFinite(extent.maximum)) {
    return null;
  }

  const format = (value: number) =>
    value.toLocaleString(undefined, { maximumFractionDigits: 3 });
  return `${format(extent.minimum)} – ${format(extent.maximum)}`;
}
