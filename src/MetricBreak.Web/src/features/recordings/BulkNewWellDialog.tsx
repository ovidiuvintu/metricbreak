import { useState } from "react";
import { Alert, Button, Checkbox, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, TextField, Typography } from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import { newWellError, reviewedWellIdentity, type NewWellGroup, type WellIdentity } from "./bulkWellCreation";
import type { WellAssignmentDestination } from "./recordingCatalogApi";

interface Props {
  group: NewWellGroup;
  selectedCount: number;
  wells: readonly WellAssignmentDestination[];
  groups: readonly NewWellGroup[];
  plans: Readonly<Record<string, WellIdentity>>;
  onClose: () => void;
  onConfirm: (identity: WellIdentity) => void;
}

export function BulkNewWellDialog({ group, selectedCount, wells, groups, plans, onClose, onConfirm }: Props) {
  const [name, setName] = useState(group.wellName);
  const [api, setApi] = useState(group.apiUwi ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const identity = reviewedWellIdentity(name, api);
  const error = newWellError(group, identity, api, wells, groups, plans);
  return (
    <ModalDialog open onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="bulk-create-well-title">
      <DialogTitle id="bulk-create-well-title">Create well from CSV metadata</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography>
            Create one well and assign {selectedCount} selected {selectedCount === 1 ? "treatment" : "treatments"} to it when you import.
          </Typography>
          <TextField label="Well name" required value={name}
            slotProps={{ htmlInput: { readOnly: !!group.wellName } }}
            helperText={group.wellName ? "Detected from CSV" : "Enter a name for the detected API/UWI"}
            onChange={event => { setName(event.target.value); setConfirmed(false); }} />
          <TextField label="API / UWI" value={api}
            slotProps={{ htmlInput: { readOnly: !!group.apiUwi } }}
            helperText={group.apiUwi ? "Detected from CSV" : "Optional; 10 to 14 digits"}
            onChange={event => { setApi(event.target.value); setConfirmed(false); }} />
          {error && <Alert severity="warning">{error}</Alert>}
          <FormControlLabel label="I confirm this well identity"
            control={<Checkbox checked={confirmed} onChange={(_, checked) => setConfirmed(checked)} />} />
          <Typography variant="body2" color="text.secondary">
            Nothing is created until import. You can undo this selection before importing.
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!confirmed || !!error || selectedCount === 0}
          onClick={() => onConfirm(identity)}>Create on import</Button>
      </DialogActions>
    </ModalDialog>
  );
}
