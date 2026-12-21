export interface Overview {
  totalSamples: number;
  channelColorRoster?: { channelId: string; name: string }[] | null;
  discontinuities?: { previousSequence: number; nextSequence: number }[];
  channels: { channelId: string; name: string; unit: string | null; valueType: string; values?: (number | null)[] }[];
}

export interface ChartSelection {
  url: string;
  channelId: string | null;
  channelName: string | null;
  /** Stable descriptor for a saved recording, whose temporary channel IDs are regenerated. */
  savedChannel?: Pick<Overview["channels"][number], "name" | "unit" | "valueType">;
}

/**
 * Live replay channel IDs are stable within a session. Saved chart previews,
 * however, reopen the archived recording for each request and mint new IDs.
 * Resolve saved selections by their exact descriptor, never by a fuzzy name
 * or by position. Do not guess if the descriptor is ambiguous.
 */
export function resolveChartChannel(channels: Overview["channels"], selection: ChartSelection) {
  if (selection.channelId === null) return undefined;
  const identity = selection.savedChannel;
  if (!identity) return channels.find(channel => channel.channelId === selection.channelId);

  const matches = channels.filter(channel =>
    channel.name === identity.name &&
    channel.unit === identity.unit &&
    channel.valueType === identity.valueType);
  return matches.length === 1 ? matches[0] : undefined;
}
