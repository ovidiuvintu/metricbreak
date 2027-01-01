export interface CsvChannelMapping {
  sourceName: string;
  sourceUnit: string | null;
  name: string;
  unit: string | null;
  assumedSourceUnit?: string | null;
}

export interface MappingColumn {
  index: number;
  name: string;
  unit?: string | null;
}

export function effectiveChannelMappings(mappings: CsvChannelMapping[]): CsvChannelMapping[] {
  const normalized = mappings.map(mapping => ({
    ...mapping,
    name: mapping.name.trim(),
    unit: mapping.unit?.trim() || null,
    assumedSourceUnit: mapping.assumedSourceUnit?.trim() || null,
  }));
  return normalized.filter(mapping => mapping.sourceName !== mapping.name ||
    mapping.sourceUnit !== mapping.unit || mapping.assumedSourceUnit !== null);
}

export function mappedChannelNames(columns: MappingColumn[], timestampIndex: number | "",
  mappings: CsvChannelMapping[], timeColumnIndex: number | "" = ""): string[] {
  return columns.filter(column => column.index !== timestampIndex && column.index !== timeColumnIndex)
    .map(column => mappings.find(mapping => mapping.sourceName === column.name)?.name.trim() ?? column.name);
}

export function mappingValidationError(columns: MappingColumn[], timestampIndex: number | "",
  mappings: CsvChannelMapping[], timeColumnIndex: number | "" = ""): string {
  if (mappings.length === 0) return "";
  const names = mappedChannelNames(columns, timestampIndex, mappings, timeColumnIndex);
  if (mappings.some(mapping => !columns.some(column => column.index !== timestampIndex && column.index !== timeColumnIndex && column.name === mapping.sourceName)))
    return "Timestamp columns cannot be mapped as telemetry channels.";
  if (names.some(name => !name || name.length > 256)) return "Enter a valid canonical name for every mapped channel.";
  if (new Set(names.map(name => name.toLowerCase())).size !== names.length)
    return "Canonical channel names must be unique.";
  for (const mapping of effectiveChannelMappings(mappings)) {
    const input = mapping.sourceUnit ?? mapping.assumedSourceUnit;
    if (input !== mapping.unit && (!input || !mapping.unit))
      return `Confirm the actual and target units for ${mapping.sourceName}, or keep its original unit.`;
  }
  return "";
}
