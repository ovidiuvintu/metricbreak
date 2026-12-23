import { describe, expect, it } from "vitest";
import { fracChannelAliasTemplate, MAX_ALIAS_TEMPLATE_BYTES, parseChannelAliasTemplate, suggestChannelMappings } from "./channelAliasTemplates";
import type { CsvChannelMapping, MappingColumn } from "./channelMappings";

function columns(...items: [string, string | null][]): MappingColumn[] {
  return items.map(([name, unit], index) => ({ index: index + 1, name, unit }));
}

describe("deterministic CSV header templates", () => {
  it("recognizes only whole normalized aliases and converts compatible declared units", () => {
    const csv = columns(["tr-press", "kPa"], ["SLRY RATE", "L/min"], ["P_TREAT_TARGET", "psi"], ["Flow", "L/min"]);
    const expected = [
      { sourceName: "tr-press", sourceUnit: "kPa", name: "Treating_Pressure", unit: "psi", assumedSourceUnit: null },
      { sourceName: "SLRY RATE", sourceUnit: "L/min", name: "Slurry_Rate", unit: "bbl/min", assumedSourceUnit: null },
    ];
    expect(suggestChannelMappings(csv, []).mappings).toEqual(expected);
    expect(suggestChannelMappings(csv, []).mappings).toEqual(expected);
    expect(suggestChannelMappings(csv, []).notices).toEqual([]);
  });

  it("does not infer units from even explicit-looking header suffixes or reinterpret bpm", () => {
    const result = suggestChannelMappings(columns(["Treating_Pressure_psi", null], ["Slurry_Rate_bpm", "bpm"]), []);
    expect(result.mappings).toEqual([
      { sourceName: "Treating_Pressure_psi", sourceUnit: null, name: "Treating_Pressure", unit: null, assumedSourceUnit: null },
      { sourceName: "Slurry_Rate_bpm", sourceUnit: "bpm", name: "Slurry_Rate", unit: "bpm", assumedSourceUnit: null },
    ]);
    expect(result.notices).toHaveLength(2);
    expect(result.notices[0]).toContain("no declared unit");
    expect(result.notices[1]).toContain("kept unchanged");
  });

  it("skips incompatible known units and never changes the case of unit symbols", () => {
    const result = suggestChannelMappings(columns(["TR_PRESS", "L/min"], ["WH_PRESS", "mPa"], ["WH_TEMP", "°C"]), []);
    expect(result.mappings.map(mapping => [mapping.name, mapping.unit])).toEqual([
      ["Wellhead_Pressure", "mPa"], ["Wellhead_Temperature", "degF"],
    ]);
    expect(result.notices).toEqual([expect.stringContaining("incompatible"), expect.stringContaining("mPa")]);
  });

  it("does not choose a winner when two source columns match the same target", () => {
    const result = suggestChannelMappings(columns(["TR_PRESS", "psi"], ["P_TREAT", "kPa"], ["SLRY_RATE", "bbl/min"]), []);
    expect(result.mappings.map(mapping => mapping.name)).toEqual(["Slurry_Rate"]);
    expect(result.notices).toHaveLength(2);
    expect(suggestChannelMappings(columns(["TR_PRESS", "psi"], ["Treating_Pressure", "psi"]), []).mappings).toEqual([]);
  });

  it("preserves manual/saved mappings and does not occupy their target names", () => {
    const existing: CsvChannelMapping[] = [
      { sourceName: "TR_PRESS", sourceUnit: "psi", name: "Custom pressure", unit: "kPa" },
      { sourceName: "AnotherRate", sourceUnit: "bbl/min", name: "Slurry_Rate", unit: "bbl/min" },
    ];
    const result = suggestChannelMappings(columns(["TR_PRESS", "psi"], ["AnotherRate", "bbl/min"], ["SLRY_RATE", "bbl/min"]), existing);
    expect(result.mappings).toEqual([]);
    expect(result.notices).toHaveLength(1);
    expect(existing[0].name).toBe("Custom pressure");
  });

  it("skips no-op mappings and keeps unknown channels untouched", () => {
    expect(suggestChannelMappings(columns(["Treating_Pressure", "psi"], ["Unknown", "kg"]), [])).toEqual({ mappings: [], notices: [] });
  });

  it("loads a user-authored template with exact aliases, including a UTF-8 BOM", () => {
    const template = parseChannelAliasTemplate("\uFEFF" + JSON.stringify({
      version: 1, name: "My logger", rules: [{ canonicalName: "Temperature", targetUnit: "°C", aliases: ["LOGGER_T"] }],
    }));
    const result = suggestChannelMappings(columns(["LOGGER-T", "°F"], ["TR_PRESS", "psi"]), [], template);
    expect(result.mappings).toEqual([
      { sourceName: "LOGGER-T", sourceUnit: "°F", name: "Temperature", unit: "°C", assumedSourceUnit: null },
    ]);
    expect(fracChannelAliasTemplate.name).toContain("Frac");
  });

  it("rejects ambiguous aliases, schema errors, excess size and executable-looking fields", () => {
    const rule = { canonicalName: "P", targetUnit: "psi", aliases: ["TR_PRESS"] };
    const parse = (rules: unknown[], version = 1) => parseChannelAliasTemplate(JSON.stringify({ version, name: "Custom", rules }));
    expect(() => parse([rule, { canonicalName: "Q", targetUnit: "psi", aliases: ["tr-press"] }])).toThrow(/Ambiguous alias/);
    expect(() => parse([rule, { ...rule, canonicalName: "p" }])).toThrow(/Duplicate canonical name/);
    expect(() => parse([{ ...rule, regex: ".*" }])).toThrow();
    expect(() => parse([rule], 2)).toThrow();
    expect(() => parse([{ ...rule, targetUnit: 42 }])).toThrow();
    expect(() => parseChannelAliasTemplate("{")).toThrow(/valid JSON/);
    expect(() => parseChannelAliasTemplate(" ".repeat(MAX_ALIAS_TEMPLATE_BYTES + 1))).toThrow(/64 KB/);
  });
});
