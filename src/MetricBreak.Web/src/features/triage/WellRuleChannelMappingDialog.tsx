import { useState } from "react";
import {
  Alert, Box, Button, DialogActions, DialogContent, DialogTitle, MenuItem, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import type { ChannelMappingRow, ConfirmedRuleChannel } from "./wellRuleChannelMapping";

interface Props {
  rows: ChannelMappingRow[];
  recordingCount: number;
  onClose: () => void;
  onConfirm: (mappings: ConfirmedRuleChannel[]) => void;
}

export function WellRuleChannelMappingDialog({ rows, recordingCount, onClose, onConfirm }: Props) {
  const [selections, setSelections] = useState(() => Object.fromEntries(rows.map(row => [
    row.requirement.requested, (row.confirmed ?? row.exact ?? row.suggested)?.name ?? "",
  ])));
  const chosen = rows.flatMap(row => {
    const channel = row.candidates.find(candidate => candidate.name === selections[row.requirement.requested]);
    return channel ? [{ requested: row.requirement.requested, channel }] : [];
  });
  const unresolved = rows.length - chosen.length;

  return <ModalDialog open onClose={onClose} fullWidth maxWidth="lg" aria-labelledby="well-rule-channel-mapping-title">
    <DialogTitle id="well-rule-channel-mapping-title">Rule channel mappings</DialogTitle>
    <DialogContent dividers>
      <Stack spacing={2}>
        <Typography variant="body2" color="text.secondary">
          Checked archived channels across all {recordingCount} treatments. Confirm the actual channels for your rules. Only channels with compatible recorded units and value types in every treatment can be selected. No data or units are changed.
        </Typography>
        {unresolved > 0 && <Alert severity="warning">
          {unresolved} {unresolved === 1 ? "channel needs" : "channels need"} a compatible selection. If none is available, edit or disable the affected rules, or align the treatment channel mappings on import.
        </Alert>}
        <TableContainer>
          <Table size="small" aria-label="Required rule channels">
            <TableHead><TableRow><TableCell>Required channel</TableCell><TableCell>Recorded channel</TableCell><TableCell>Compatibility</TableCell></TableRow></TableHead>
            <TableBody>{rows.map(row => {
              const key = row.requirement.requested;
              const selected = row.candidates.find(candidate => candidate.name === selections[key]);
              const requiredUnits = [...new Set(row.requirement.uses.map(use => use.rule.expectedUnit).filter(Boolean))];
              const labels = [...new Set(row.requirement.uses.map(use => use.label))];
              return <TableRow key={key}>
                <TableCell sx={{ width: "32%", overflowWrap: "anywhere" }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{key}{requiredUnits.length > 0 ? ` [${requiredUnits.join(", ")}]` : ""}</Typography>
                  <Typography color="text.secondary" variant="caption">{labels.join(", ")}</Typography>
                </TableCell>
                <TableCell sx={{ width: "43%", minWidth: 220 }}>
                  <TextField select fullWidth size="small" label={`Map ${key}`} value={selections[key] ?? ""}
                    onChange={event => setSelections(previous => ({ ...previous, [key]: event.target.value }))}
                    slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}>
                    <MenuItem value="">Choose channel</MenuItem>
                    {row.candidates.map(channel => <MenuItem key={channel.name} value={channel.name}>
                      <Box sx={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>{channel.name} · {channel.unit ?? "unitless"} · {channel.valueType}</Box>
                    </MenuItem>)}
                  </TextField>
                </TableCell>
                <TableCell>
                  <Typography variant="body2" color={selected ? "success.main" : "warning.main"}>
                    {!selected ? (row.candidates.length ? "Selection required" : "No compatible channel") :
                      row.confirmed?.name === selected.name ? "Confirmed" :
                      row.exact?.name === selected.name ? "Exact match" :
                      row.suggested?.name === selected.name ? "Suggested — confirm" : "Compatible — confirm"}
                  </Typography>
                  {row.invalidConfirmation && <Typography variant="caption" color="warning.main">Previous mapping is no longer compatible.</Typography>}
                  {selected && <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>Available in {recordingCount}/{recordingCount} treatments</Typography>}
                </TableCell>
              </TableRow>;
            })}</TableBody>
          </Table>
        </TableContainer>
      </Stack>
    </DialogContent>
    <DialogActions>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="contained" disabled={unresolved > 0} onClick={() => onConfirm(chosen)}>Confirm mappings</Button>
    </DialogActions>
  </ModalDialog>;
}
