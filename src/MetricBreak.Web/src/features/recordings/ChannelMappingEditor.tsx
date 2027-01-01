import { useRef, useState } from "react";
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Button, FormControl,
  InputLabel, MenuItem, Select, Stack, TextField, Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { fracChannelAliasTemplate, MAX_ALIAS_TEMPLATE_BYTES, parseChannelAliasTemplate, suggestChannelMappings } from "./channelAliasTemplates";
import { effectiveChannelMappings, type CsvChannelMapping, type MappingColumn } from "./channelMappings";

interface Props {
  columns: MappingColumn[];
  mappings: CsvChannelMapping[];
  onChange: (mappings: CsvChannelMapping[]) => void;
  error: string;
  disabled?: boolean;
  defaultExpanded?: boolean;
}

export function ChannelMappingEditor({ columns, mappings, onChange, error, disabled = false, defaultExpanded }: Props) {
  const [template, setTemplate] = useState(fracChannelAliasTemplate);
  const [templateError, setTemplateError] = useState("");
  const [loadingTemplate, setLoadingTemplate] = useState(false);
  const templateRequest = useRef(0);
  const suggestions = suggestChannelMappings(columns, mappings, template);
  const [expanded, setExpanded] = useState(defaultExpanded ?? (mappings.length > 0));
  async function loadTemplate(file: File) {
    const request = ++templateRequest.current;
    setLoadingTemplate(true);
    setTemplateError("");
    try {
      if (file.size > MAX_ALIAS_TEMPLATE_BYTES) throw new Error("Alias template exceeds the 64 KB limit.");
      const loaded = parseChannelAliasTemplate(await file.text());
      if (request === templateRequest.current) setTemplate(loaded);
    } catch (error) {
      if (request === templateRequest.current) setTemplateError(error instanceof Error ? error.message : "Unable to load alias template.");
    } finally {
      if (request === templateRequest.current) setLoadingTemplate(false);
    }
  }
  const [sourceName, setSourceName] = useState("");
  const available = columns.filter(column => !mappings.some(mapping => mapping.sourceName === column.name));
  const selected = available.find(column => column.name === sourceName);
  const count = effectiveChannelMappings(mappings).length;

  function update(name: string, changes: Partial<CsvChannelMapping>) {
    onChange(mappings.map(mapping => mapping.sourceName === name ? { ...mapping, ...changes } : mapping));
  }

  return (
    <Accordion expanded={expanded} onChange={(_, value) => setExpanded(value)} disableGutters variant="outlined">
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Typography>Map channel names and units (optional){count > 0 ? ` · ${count} mapped` : ""}{suggestions.mappings.length > 0 ? ` · ${suggestions.mappings.length} suggested` : ""}</Typography>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">
            Choose a source column, give it a consistent name, and optionally convert its numeric values to a compatible unit.
            Original CSV data is unchanged. Changing mappings clears configured calculations and presets.
          </Typography>
          <Stack spacing={0.75} sx={{ borderBottom: 1, borderColor: "divider", pb: 1.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 500, overflowWrap: "anywhere" }}>
              {template.name}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Review suggested aliases before importing. Existing mappings are never replaced.
              {template === fracChannelAliasTemplate && " Common examples, not a certified vendor format."}
            </Typography>
            {suggestions.mappings.length > 0 && (
              <Stack spacing={0.25} sx={{ maxHeight: 144, overflowY: "auto" }}>
                {suggestions.mappings.map(mapping => (
                  <Typography key={mapping.sourceName} variant="body2" sx={{ overflowWrap: "anywhere" }}>
                    {mapping.sourceName}{mapping.sourceUnit ? ` [${mapping.sourceUnit}]` : ""} → {mapping.name}{mapping.unit ? ` [${mapping.unit}]` : ""}
                  </Typography>
                ))}
              </Stack>
            )}
            {suggestions.notices.length > 0 && (
              <Alert severity="warning">
                <Stack spacing={0.25}>
                  {suggestions.notices.slice(0, 5).map(message => <Typography key={message} variant="body2">{message}</Typography>)}
                  {suggestions.notices.length > 5 && <Typography variant="body2">
                    {suggestions.notices.length - 5} more columns require review.
                  </Typography>}
                </Stack>
              </Alert>
            )}
            {templateError && <Alert severity="error">{templateError} Previous template was retained.</Alert>}
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
              <Button size="small" variant="outlined" disabled={disabled || loadingTemplate || suggestions.mappings.length === 0}
                onClick={() => onChange([...mappings, ...suggestions.mappings])}>
                Apply suggested mappings{suggestions.mappings.length > 0 ? ` (${suggestions.mappings.length})` : ""}
              </Button>
              <Button component="label" size="small" variant="text" disabled={disabled || loadingTemplate}>
                Load alias template
                <input type="file" hidden accept=".json,application/json" aria-label="Choose channel alias template"
                  onChange={event => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void loadTemplate(file);
                  }} />
              </Button>
              {template !== fracChannelAliasTemplate && (
                <Button size="small" disabled={disabled || loadingTemplate} onClick={() => {
                  ++templateRequest.current;
                  setTemplate(fracChannelAliasTemplate);
                  setTemplateError("");
                }}>Use built-in template</Button>
              )}
            </Stack>
            {suggestions.mappings.length === 0 && <Typography variant="caption" color="text.secondary">
              No additional unambiguous mappings suggested.
            </Typography>}
          </Stack>
          {error && <Alert severity="warning">{error}</Alert>}
          {mappings.map(mapping => (
            <Stack key={mapping.sourceName} spacing={1} sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 1.5 }}>
              <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
                <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                  {mapping.sourceName} {mapping.sourceUnit ? `[${mapping.sourceUnit}]` : "(no declared unit)"}
                </Typography>
                <Button size="small" disabled={disabled} aria-label={`Remove mapping for ${mapping.sourceName}`}
                  onClick={() => onChange(mappings.filter(item => item.sourceName !== mapping.sourceName))}>Remove</Button>
              </Stack>
              <TextField size="small" fullWidth disabled={disabled} label={`Canonical name for ${mapping.sourceName}`}
                value={mapping.name} slotProps={{ htmlInput: { maxLength: 256 } }}
                onChange={event => update(mapping.sourceName, { name: event.target.value })} />
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                {!mapping.sourceUnit && (
                  <TextField size="small" fullWidth disabled={disabled} label={`Actual source unit for ${mapping.sourceName}`}
                    value={mapping.assumedSourceUnit ?? ""} slotProps={{ htmlInput: { maxLength: 128 } }}
                    helperText="Only enter a unit if you know what the recorded values represent."
                    onChange={event => {
                      const unit = event.target.value || null;
                      update(mapping.sourceName, {
                        assumedSourceUnit: unit,
                        unit: mapping.unit === (mapping.assumedSourceUnit ?? null) ? unit : mapping.unit,
                      });
                    }} />
                )}
                <TextField size="small" fullWidth disabled={disabled} label={`Target unit for ${mapping.sourceName}`}
                  value={mapping.unit ?? ""} slotProps={{ htmlInput: { maxLength: 128 } }}
                  onChange={event => update(mapping.sourceName, { unit: event.target.value || null })} />
              </Stack>
            </Stack>
          ))}
          <Stack direction="row" spacing={1}>
            <FormControl size="small" fullWidth disabled={disabled || available.length === 0}>
              <InputLabel id="csv-mapping-column-label">Source channel</InputLabel>
              <Select labelId="csv-mapping-column-label" label="Source channel" value={selected?.name ?? ""}
                onChange={event => setSourceName(event.target.value)}>
                {available.map(column => <MenuItem key={column.index} value={column.name}>{column.name}</MenuItem>)}
              </Select>
            </FormControl>
            <Button variant="outlined" disabled={disabled || !selected} sx={{ flexShrink: 0 }}
              onClick={() => {
                if (!selected) return;
                onChange([...mappings, {
                  sourceName: selected.name, sourceUnit: selected.unit ?? null,
                  name: selected.name, unit: selected.unit ?? null,
                }]);
                setSourceName("");
              }}>Add mapping</Button>
          </Stack>
          <Typography variant="caption" color="text.secondary">
            Supported conversions: Pa, kPa, MPa, bar, psi; bbl/min, L/min, m³/min;
            bbl, L, m³; °C and °F. Unit symbols are case-sensitive. Unknown or ambiguous units
            can be kept unchanged; MetricBreak will not guess their meaning.
          </Typography>
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}
