import { useState } from "react";
import { Alert, Button, Stack, TextField } from "@mui/material";
import { SettingsCard } from "./SettingsCard";
import {
  isAbsoluteProjectFolder,
  readDefaultProjectsFolder,
  saveDefaultProjectsFolder,
} from "../features/projects/projectFolderPreference";

export function ProjectFolderSettings() {
  const [folder, setFolder] = useState(readDefaultProjectsFolder);
  const [saved, setSaved] = useState(folder);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = (candidate = folder) => {
    const value = candidate.trim();
    if (value && !isAbsoluteProjectFolder(value)) {
      setError("Enter an absolute folder path on the machine running MetricBreak.");
      return;
    }

    try {
      saveDefaultProjectsFolder(value);
      setSaved(value);
      setFolder(value);
      setError(null);
      setMessage(value ? "Default projects folder saved." : "Default projects folder cleared.");
    } catch {
      setError("Unable to save this preference in your browser.");
    }
  };

  return (
    <SettingsCard title="Projects">
      <TextField
        size="small"
        label="Default projects folder"
        placeholder={"C:\\MetricBreak\\Projects"}
        value={folder}
        onChange={(event) => {
          setFolder(event.target.value);
          setMessage(null);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && folder.trim() !== saved) save();
        }}
        helperText="Prefills the root directory for new projects."
        error={Boolean(error)}
      />
      {error && <Alert severity="error">{error}</Alert>}
      {message && <Alert severity="success">{message}</Alert>}
      <Stack direction="row" spacing={1}>
        <Button variant="outlined" disabled={folder.trim() === saved} onClick={() => save()}>
          Save default folder
        </Button>
        <Button disabled={!folder && !saved} onClick={() => save("")}>
          Reset
        </Button>
      </Stack>
    </SettingsCard>
  );
}
