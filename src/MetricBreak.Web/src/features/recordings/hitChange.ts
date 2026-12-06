import type { PrecedingChange, AnalysisReading } from "../analysis/analysisTypes";

export function breakpointChannelIdsFor(
  breakpointId: string | null,
  breakpoints: { breakpointId: string; channelId: string }[],
  composites: { breakpointId: string; conditions: { channelId: string }[] }[],
): string[] {
  if (!breakpointId) return [];
  const simple = breakpoints.find((item) => item.breakpointId === breakpointId);
  if (simple) return [simple.channelId];
  const composite = composites.find((item) => item.breakpointId === breakpointId);
  return composite?.conditions.map((condition) => condition.channelId) ?? [];
}

export function hitChannelIds(
  channelId: string | null | undefined,
  breakpointChannelIds: string[],
): string[] {
  const ids: string[] = [];
  const add = (id: string | null | undefined) => {
    const trimmed = id?.trim() ?? "";
    if (!trimmed || trimmed === "00000000-0000-0000-0000-000000000000" || ids.includes(trimmed)) return;
    ids.push(trimmed);
  };
  add(channelId);
  for (const id of breakpointChannelIds) add(id);
  return ids;
}

export function selectHitChanges(
  changes: PrecedingChange[],
  breakpointChannelIds: string[],
  watchedChannelIds: string[],
): PrecedingChange[] {
  const byId = new Map(changes.map((change) => [change.channelId, change]));
  const seen = new Set<string>();
  const ordered: PrecedingChange[] = [];
  const take = (id: string) => {
    if (seen.has(id)) return;
    const change = byId.get(id);
    if (!change) return;
    seen.add(id);
    ordered.push(change);
  };
  for (const id of breakpointChannelIds) take(id);
  for (const id of watchedChannelIds) take(id);
  return ordered;
}

export function formatChange(change: PrecedingChange): string {
  const unit = change.unit?.trim();
  const name = unit ? `${change.name} (${unit})` : change.name;
  return `${name}: ${formatReading(change.previous)} → ${formatReading(change.current)}`;
}

function formatReading(reading: AnalysisReading): string {
  if (reading.valueType === "Numeric") {
    return reading.numericValue == null || !Number.isFinite(reading.numericValue)
      ? "N/A"
      : reading.numericValue.toLocaleString();
  }
  if (reading.valueType === "Boolean") return reading.booleanValue ? "True" : "False";
  if (reading.valueType === "Categorical") return reading.text ?? "N/A";
  return "N/A";
}
