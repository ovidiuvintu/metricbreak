import { useState } from "react";
import { Alert, Button, Card, CardContent, Stack, TextField, Typography } from "@mui/material";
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

  const save = () => {
    const value = folder.trim();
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
    <Card variant="outlined">
      <CardContent>
        <Stack spacing={1.5}>
          <Typography variant="subtitle1">Projects</Typography>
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
            helperText="Prefills the root directory for new projects. Clear the field to remove the default."
            error={Boolean(error)}
          />
          {error && <Alert severity="error">{error}</Alert>}
          {message && <Alert severity="success">{message}</Alert>}
          <Button variant="outlined" disabled={folder.trim() === saved} onClick={save} sx={{ alignSelf: "flex-start" }}>
            Save default folder
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
