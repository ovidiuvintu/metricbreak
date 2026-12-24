import { useDomainText } from "../presentation/DomainPresentationProvider";
import { useState } from "react";
import { Alert, Box, Button, FormControlLabel, Switch, Typography } from "@mui/material";
import {
  clearSavedTriageRules,
  loadRulesPinned,
  saveRulesPinned,
} from "../features/triage/triagePreferences";
import { SettingsCard } from "./SettingsCard";

export function TriageSettings() {
  const domainText = useDomainText();
  const [pinned, setPinned] = useState(loadRulesPinned);
  const [cleared, setCleared] = useState(false);

  return (
    <SettingsCard
      title={domainText("Triage")}
      description={domainText("Applies the next time the Triage page is opened.")}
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
        label="Open the rules drawer by default"
      />
      <Box>
        <Button
          variant="outlined"
          onClick={() => {
            clearSavedTriageRules();
            setCleared(true);
          }}
        >{domainText("Reset saved triage rules")}</Button>
      </Box>
      {cleared && <Alert severity="success">{domainText("Saved triage rules cleared.")}</Alert>}
      <Typography variant="caption" color="text.secondary">
        Clearing rules does not delete scans or your CSV files.
      </Typography>
    </SettingsCard>
  );
}
