import { useDomainText } from "../presentation/DomainPresentationProvider";
import { useEffect, useState } from "react";
import { Alert, Button, Stack, TextField } from "@mui/material";
import { SettingsCard } from "./SettingsCard";
import { projectLocationApi } from "../features/projects/projectLocationApi";

export function ProjectFolderSettings() {
  const domainText = useDomainText();
  const [folder, setFolder] = useState("");
  const [saved, setSaved] = useState("");
  const [defaultFolder, setDefaultFolder] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void projectLocationApi.get().then((location) => {
      if (!active) return;
      setFolder(location.folder);
      setSaved(location.folder);
      setDefaultFolder(location.defaultFolder);
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : domainText("Unable to load project location."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [domainText]);

  async function save(candidate: string | null) {
    setLoading(true);
    setMessage(null);
    setError(null);
    try {
      const location = await projectLocationApi.save(candidate);
      setFolder(location.folder);
      setSaved(location.folder);
      setDefaultFolder(location.defaultFolder);
      setMessage(domainText("Project location saved. Existing projects are not moved."));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : domainText("Unable to save project location."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SettingsCard title={domainText("Projects")}>
      <TextField size="small" label={domainText("Projects folder")} value={folder} disabled={loading}
        onChange={(event) => { setFolder(event.target.value); setMessage(null); setError(null); }}
        helperText={domainText("Absolute path on the machine running the API. New projects are created here; existing projects are not moved. Open lists projects in this folder.")}
        error={Boolean(error)} />
      {error && <Alert severity="error">{error}</Alert>}
      {message && <Alert severity="success">{message}</Alert>}
      <Stack direction="row" spacing={1}>
        <Button variant="outlined" disabled={loading || !folder.trim() || folder.trim() === saved} onClick={() => void save(folder.trim())}>
          Save folder
        </Button>
        <Button disabled={loading || !defaultFolder || saved === defaultFolder} onClick={() => void save(null)}>
          Reset to default
        </Button>
      </Stack>
    </SettingsCard>
  );
}
