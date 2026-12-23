import fracTemplateJson from "./mappingTemplates/frac-common.json?raw";
import type { CsvChannelMapping, MappingColumn } from "./channelMappings";

export interface ChannelAliasRule {
  canonicalName: string;
  targetUnit: string | null;
  aliases: string[];
}

export interface ChannelAliasTemplate {
  version: 1;
  name: string;
  rules: ChannelAliasRule[];
}

export interface ChannelAliasSuggestions {
  mappings: CsvChannelMapping[];
  notices: string[];
}

export const MAX_ALIAS_TEMPLATE_BYTES = 64 * 1024;

// Only case, outer whitespace and common word separators are normalized.
// Never strip arbitrary punctuation, guess suffixes or use fuzzy/regex matching.
function aliasKey(value: string): string {
  return value.trim().toLowerCase().replace(/[ _-]+/g, "_");
}

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && value.trim().length > 0 &&
    value === value.trim() && !/\p{Cc}/u.test(value);
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key));
}

// Custom templates are data, not code. Validate the entire document before
// proposing anything. An alias can belong to only one canonical channel.
export function parseChannelAliasTemplate(json: string): ChannelAliasTemplate {
  if (new TextEncoder().encode(json).length > MAX_ALIAS_TEMPLATE_BYTES) {
    throw new Error("Alias template exceeds the 64 KB limit.");
  }
  let data: unknown;
  try { data = JSON.parse(json.replace(/^\uFEFF/, "")); }
  catch { throw new Error("Alias template is not valid JSON."); }
  if (!object(data) || !hasOnlyKeys(data, ["version", "name", "rules"]) ||
      data.version !== 1 || !validText(data.name, 100) ||
      !Array.isArray(data.rules) || data.rules.length < 1 || data.rules.length > 100) {
    throw new Error("Alias template requires version 1, a name and 1–100 rules.");
  }
  const owners = new Map<string, string>();
  const targets = new Set<string>();
  const rules: ChannelAliasRule[] = [];
  for (const item of data.rules as unknown[]) {
    if (!object(item) || !hasOnlyKeys(item, ["canonicalName", "targetUnit", "aliases"]) ||
        !validText(item.canonicalName, 256) ||
        !(item.targetUnit === null || validText(item.targetUnit, 128)) ||
        !Array.isArray(item.aliases) || item.aliases.length > 50 ||
        !item.aliases.every(alias => validText(alias, 256))) {
      throw new Error("Each rule needs a canonical name, a target unit (or null), and up to 50 literal aliases.");
    }
    const canonicalName = item.canonicalName;
    const aliases = item.aliases as string[];
    const targetUnit = item.targetUnit;
    const key = aliasKey(canonicalName);
    if (targets.has(key)) throw new Error(`Duplicate canonical name: ${canonicalName}.`);
    targets.add(key);
    for (const alias of [canonicalName, ...aliases]) {
      const normalized = aliasKey(alias);
      const previous = owners.get(normalized);
      if (previous !== undefined && previous !== canonicalName) {
        throw new Error(`Ambiguous alias "${alias}" matches ${previous} and ${canonicalName}.`);
      }
      owners.set(normalized, canonicalName);
    }
    rules.push({ canonicalName, targetUnit, aliases });
  }
  return { version: 1, name: data.name, rules };
}

export const fracChannelAliasTemplate = parseChannelAliasTemplate(fracTemplateJson);

// Match the supported conversion families of CsvChannelMappings in ingestion.
// This only proposes a target; the backend remains authoritative and validates
// the actual source unit, numeric channel type and conversion on import.
const unitFamilies: ReadonlyArray<ReadonlyArray<string>> = [
  ["psi", "PSI", "Pa", "kPa", "MPa", "bar"],
  ["bbl/min", "L/min", "m3/min", "m³/min"],
  ["bbl", "L", "m3", "m³"],
  ["degC", "°C", "degF", "°F"],
];

function unitFamily(unit: string) {
  return unitFamilies.findIndex(family => family.includes(unit));
}

export function suggestChannelMappings(
  columns: MappingColumn[],
  existing: CsvChannelMapping[],
  template: ChannelAliasTemplate = fracChannelAliasTemplate,
): ChannelAliasSuggestions {
  // Callers pass telemetry columns only, excluding the selected timestamp.
  const byAlias = new Map<string, ChannelAliasRule>();
  for (const rule of template.rules) {
    for (const alias of [rule.canonicalName, ...rule.aliases]) byAlias.set(aliasKey(alias), rule);
  }
  const existingBySource = new Map(existing.map(mapping => [mapping.sourceName, mapping]));
  const matches = columns.flatMap(column => {
    const rule = byAlias.get(aliasKey(column.name));
    return rule && !existingBySource.has(column.name) ? [{ column, rule }] : [];
  });
  const targetCounts = new Map<string, number>();
  for (const { rule } of matches) {
    const target = rule.canonicalName.toLowerCase();
    targetCounts.set(target, (targetCounts.get(target) ?? 0) + 1);
  }

  const mappings: CsvChannelMapping[] = [];
  const notices: string[] = [];
  for (const { column, rule } of matches) {
    const target = rule.canonicalName.toLowerCase();
    // Reject overlapping aliases rather than choosing a winner. Also avoid
    // collisions with untouched columns, or names reserved by manual mappings.
    if (targetCounts.get(target)! > 1 || columns.some(other => other.index !== column.index &&
        (existingBySource.get(other.name)?.name.trim() ?? other.name).toLowerCase() === target)) {
      notices.push(`${column.name}: multiple columns could use "${rule.canonicalName}". Review manually.`);
      continue;
    }

    const sourceUnit = column.unit ?? null;
    let unit = sourceUnit;
    if (rule.targetUnit !== null && sourceUnit !== rule.targetUnit) {
      if (sourceUnit === null) {
        notices.push(`${column.name}: no declared unit. Confirm the actual unit if you want conversion.`);
      } else {
        const from = unitFamily(sourceUnit);
        const to = unitFamily(rule.targetUnit);
        if (from >= 0 && from === to) {
          unit = rule.targetUnit;
        } else if (from >= 0 && to >= 0) {
          notices.push(`${column.name}: "${sourceUnit}" is incompatible with "${rule.targetUnit}". Review manually.`);
          continue;
        } else {
          // Unknown or ambiguous strings (such as bpm) may be retained, never
          // silently reinterpreted or relabeled as the desired target unit.
          notices.push(`${column.name}: unit "${sourceUnit}" kept unchanged; verify it before using a shared rule.`);
        }
      }
    }
    if (column.name === rule.canonicalName && sourceUnit === unit) continue;
    mappings.push({ sourceName: column.name, sourceUnit, name: rule.canonicalName, unit, assumedSourceUnit: null });
  }
  return { mappings, notices };
}
