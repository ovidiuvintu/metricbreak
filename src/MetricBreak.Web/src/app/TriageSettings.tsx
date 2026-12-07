import { useState } from "react";
import { Alert, Box, Button, FormControlLabel, Switch, Typography } from "@mui/material";
import {
  clearSavedTriageRules,
  loadRulesPinned,
  saveRulesPinned,
} from "../features/triage/triagePreferences";
import { SettingsCard } from "./SettingsCard";

export function TriageSettings() {
  const [pinned, setPinned] = useState(loadRulesPinned);
  const [cleared, setCleared] = useState(false);

  return (
    <SettingsCard
      title="Triage"
      description="Applies the next time the Triage page is opened."
    >
      <FormControlLabel
        control={
          <Switch
            checked={pinned}
            onChange={(_, checked) => {
              setPinned(checked);
              saveRulesPinned(checked);
            }}
          />
        }
        label="Pin the rules panel beside the charts"
      />
      <Box>
        <Button
          variant="outlined"
          onClick={() => {
            clearSavedTriageRules();
            setCleared(true);
          }}
        >
          Reset saved triage rules
        </Button>
      </Box>
      {cleared && <Alert severity="success">Saved triage rules cleared.</Alert>}
      <Typography variant="caption" color="text.secondary">
        Clearing rules does not delete scans or your CSV files.
      </Typography>
    </SettingsCard>
  );
}
