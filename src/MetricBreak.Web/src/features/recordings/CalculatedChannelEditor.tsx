import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useState } from "react";
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { calculationTemplates, describeCalculation, type CalculatedChannel, type CalculationOperation } from "./calculatedChannels";

interface Props {
  columns: string[];
  definitions: CalculatedChannel[];
  onChange: (definitions: CalculatedChannel[]) => void;
}

const empty = (): CalculatedChannel => ({
  name: "", unit: "", operation: "Subtract", leftChannel: "", rightChannel: "", scale: 1,
});

export function CalculatedChannelEditor({ columns, definitions, onChange }: Props) {
  const domainText = useDomainText();
  const [expanded, setExpanded] = useState(false);
  const [template, setTemplate] = useState("");
  const [draft, setDraft] = useState<CalculatedChannel>(empty);
  const [confirmed, setConfirmed] = useState(false);
  const selected = template === "" ? null : calculationTemplates[Number(template)];
  const integral = draft.operation === "Integrate";
  const timeBased = integral || draft.operation === "RateOfChange";
  const valid = draft.name.trim().length > 0 && draft.name.trim().length <= 100 &&
    ![...columns, ...definitions.map(d => d.name)].some(n => n.toLowerCase() === draft.name.trim().toLowerCase()) &&
    (draft.unit?.length ?? 0) <= 32 && columns.includes(draft.leftChannel) &&
    (timeBased ? Number.isFinite(draft.maximumIntervalSeconds) && Number(draft.maximumIntervalSeconds) > 0 : columns.includes(draft.rightChannel ?? "")) &&
    Number.isFinite(draft.scale) && draft.scale !== 0 && (selected === null || confirmed) &&
    definitions.length < 16 && columns.length + definitions.length < 100;
  function chooseTemplate(value: string) {
    setTemplate(value);
    setConfirmed(false);
    const t = value === "" ? null : calculationTemplates[Number(value)];
    setDraft(t ? { ...t.definition, leftChannel: "", rightChannel: t.inputs.length === 2 ? "" : null } : empty());
  }
  function add() {
    if (!valid) return;
    onChange([...definitions, { ...draft, name: draft.name.trim(), unit: draft.unit?.trim() || null,
      rightChannel: timeBased ? null : draft.rightChannel, maximumIntervalSeconds: timeBased ? draft.maximumIntervalSeconds : null,
      resetAtStage: integral && draft.resetAtStage === true }]);
    setExpanded(false);
    chooseTemplate("");
  }
  return (
    <Stack spacing={1}>
      <Button variant="outlined" onClick={() => setExpanded(v => !v)} sx={{ alignSelf: "flex-start" }}>
        {expanded ? "Hide calculated channel setup" : "Add calculated channels (optional)"}
      </Button>
      {definitions.map((d, i) => (
        <Stack key={d.name} direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="body2">{d.name}{d.unit ? ` (${d.unit})` : ""}</Typography>
            <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{describeCalculation(d)}</Typography>
          </Box>
          <Button size="small" onClick={() => onChange(definitions.filter((_, j) => i !== j))}>Remove</Button>
        </Stack>
      ))}
      {expanded && (
        <Stack spacing={1.5} sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 2 }}>
          <TextField select size="small" label="Calculation template" value={template} onChange={e => chooseTemplate(e.target.value)}>
            <MenuItem value="">Custom (any industry)</MenuItem>
            {calculationTemplates.map((t, i) => <MenuItem key={t.label} value={String(i)}>Frac: {t.label}</MenuItem>)}
          </TextField>
          {selected && <Alert severity="info">{selected.guidance}</Alert>}
          <TextField size="small" label="Calculated channel name" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
          <TextField size="small" label="Output unit" value={draft.unit ?? ""} onChange={e => setDraft({ ...draft, unit: e.target.value })} disabled={!!selected} />
          {!selected && (
            <TextField select size="small" label="Operation" value={draft.operation} onChange={e => {
              const operation = e.target.value as CalculationOperation;
              setDraft({ ...draft, operation, rightChannel: operation === "Integrate" || operation === "RateOfChange" ? null : "",
                maximumIntervalSeconds: operation === "Integrate" || operation === "RateOfChange" ? 5 : null, resetAtStage: false });
            }}>
              {(["Add", "Subtract", "Multiply", "Divide", "Integrate", "RateOfChange"] as const).map(op => <MenuItem key={op} value={op}>{op}</MenuItem>)}
            </TextField>
          )}
          <TextField select size="small" label={selected?.inputs[0] ?? "Input channel A"} value={draft.leftChannel}
            onChange={e => { setDraft({ ...draft, leftChannel: e.target.value }); setConfirmed(false); }}>
            <MenuItem value="">Choose recorded channel</MenuItem>
            {columns.map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}
          </TextField>
          {!timeBased && (
            <TextField select size="small" label={selected?.inputs[1] ?? "Input channel B"} value={draft.rightChannel ?? ""}
              onChange={e => { setDraft({ ...draft, rightChannel: e.target.value }); setConfirmed(false); }}>
              <MenuItem value="">Choose recorded channel</MenuItem>
              {columns.map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}
            </TextField>
          )}
          {!selected && <TextField size="small" type="number" label="Scale multiplier" value={Number.isFinite(draft.scale) ? draft.scale : ""} onChange={e => setDraft({ ...draft, scale: e.target.value === "" ? NaN : Number(e.target.value) })} />}
          {timeBased && <>
            <TextField size="small" type="number" label="Maximum interval (seconds)" value={draft.maximumIntervalSeconds ?? ""}
              onChange={e => setDraft({ ...draft, maximumIntervalSeconds: Number(e.target.value) })} />
            {integral && !selected && <FormControlLabel label={domainText("Reset at explicit stage markers")} control={<Checkbox checked={!!draft.resetAtStage} onChange={(_, checked) => setDraft({ ...draft, resetAtStage: checked })} />} />}
            <Typography variant="caption">{integral ? "Integral uses actual timestamp intervals. Missing or backward data, or an interval beyond the limit, makes the total unknown until its next reset." : domainText("Rate of change uses adjacent recorded samples and actual seconds. The first sample, missing inputs, duplicate or backward timestamps, and recording gaps give no derivative.")}</Typography>
          </>}
          {selected && <FormControlLabel label="I confirmed the mapped channels and input units" control={<Checkbox checked={confirmed} onChange={(_, checked) => setConfirmed(checked)} />} />}
          <Button variant="contained" disabled={!valid} onClick={add} sx={{ alignSelf: "flex-start" }}>Add calculation</Button>
          <Typography variant="caption">Calculations are not recorded measurements. Input types are checked during import; source data is unchanged.</Typography>
        </Stack>
      )}
    </Stack>
  );
}
