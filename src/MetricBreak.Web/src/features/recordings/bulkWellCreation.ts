import type { WellAssignmentDestination } from "./recordingCatalogApi";
import type { WellMatchResult } from "./recordingTypes";

export interface WellIdentity {
  wellName: string;
  apiUwi: string | null;
}

export interface NewWellGroup extends WellIdentity {
  key: string;
  rowIndexes: number[];
  conflicting: boolean;
}

export function normalizeWellName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

// Fold ASCII case for grouping; the server performs authoritative ordinal
// identity checks, including non-ASCII names, against the archived CSV.
function nameKey(value: string): string {
  return normalizeWellName(value).replace(/[A-Z]/g, char => char.toLowerCase());
}

function overlaps(left: WellIdentity, right: WellIdentity): boolean {
  return (!!left.wellName && !!right.wellName && nameKey(left.wellName) === nameKey(right.wellName))
    || (!!left.apiUwi && left.apiUwi === right.apiUwi);
}

// Group complete identities first, then attach a partial identity only when
// it shares a field with exactly one complete identity. Do not suggest well
// creation for groups that overlap competing identities in the selected files.
export function groupNewWells(matches: readonly (WellMatchResult | null)[]): NewWellGroup[] {
  const entries = matches.flatMap((match, index) => {
    if (match?.status !== "NoMatch") return [];
    const wellName = normalizeWellName(match.detectedWellName ?? "");
    const apiUwi = match.normalizedApiUwi ?? null;
    if ((!wellName && !apiUwi) || (apiUwi && !/^[0-9]{10,14}$/.test(apiUwi))) return [];
    return [{ wellName, apiUwi, index }];
  });
  const keyOf = (identity: WellIdentity) => JSON.stringify([nameKey(identity.wellName), identity.apiUwi]);
  const complete = new Map(entries.filter(entry => entry.wellName && entry.apiUwi)
    .map(entry => [keyOf(entry), entry]));
  const groups = new Map<string, NewWellGroup>();
  for (const entry of entries) {
    const compatible = !entry.wellName || !entry.apiUwi
      ? [...complete.values()].filter(identity => overlaps(entry, identity)) : [];
    const identity = compatible.length === 1 ? compatible[0] : entry;
    const key = keyOf(identity);
    const existing = groups.get(key);
    if (existing) existing.rowIndexes.push(entry.index);
    else groups.set(key, { key, wellName: identity.wellName, apiUwi: identity.apiUwi,
      rowIndexes: [entry.index], conflicting: false });
  }
  const result = [...groups.values()];
  for (const group of result) {
    group.conflicting = result.some(other => group.key !== other.key && overlaps(group, other));
  }
  return result;
}

export function reviewedWellIdentity(wellName: string, apiUwi: string): WellIdentity {
  return { wellName: normalizeWellName(wellName), apiUwi: apiUwi.trim() ? apiUwi.replace(/[-\s]/g, "") : null };
}

export function newWellError(group: NewWellGroup, identity: WellIdentity, rawApi: string,
  wells: readonly WellAssignmentDestination[], groups: readonly NewWellGroup[],
  plans: Readonly<Record<string, WellIdentity>>): string {
  const name = identity.wellName;
  if (!name || name === "." || name === ".." || name.endsWith(".") ||
    /[\\/:*?"<>|\p{Cc}]/u.test(name) || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i.test(name))
    return "Enter a valid well name that can be used as a folder name.";
  if (rawApi.trim() && !/^[0-9]{10,14}$/.test(identity.apiUwi ?? ""))
    return "API/UWI must contain 10 to 14 digits.";
  if ((group.wellName && group.wellName !== name) || (group.apiUwi && group.apiUwi !== identity.apiUwi))
    return "The reviewed identity must preserve the detected CSV name and API/UWI.";
  if (group.conflicting || groups.some(other => other.key !== group.key && overlaps(identity, other)))
    return "Other selected CSVs share this well name or API/UWI with a different identity. Review those files separately.";
  if (wells.some(well => overlaps(identity, well)))
    return "An existing well has this name or API/UWI. Review its identity rather than creating a duplicate.";
  if (Object.entries(plans).some(([key, plan]) => key !== group.key && overlaps(identity, plan)))
    return "Another confirmed new well already uses this name or API/UWI.";
  return "";
}
