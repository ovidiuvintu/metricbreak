
import { useEffect, useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItemButton, ListItemText, Stack, Typography } from "@mui/material";
import { projectApi } from "./projectApi";
import type { ProjectSummary } from "./projectTypes";

interface Props {
  open: boolean;
  onClose: () => void;
  onOpened: (project: ProjectSummary) => void | Promise<void>;
}

export function OpenProjectDialog({ open, onClose, onOpened }: Props) {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setBusy(true);
    setError("");
    void projectApi.getAvailableProjects().then((items) => {
      if (active) setProjects(items);
    }).catch((failure: unknown) => {
      if (active) {
        setProjects([]);
        setError(failure instanceof Error ? failure.message : "Unable to list projects.");
      }
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [open]);

  async function openProject(project: ProjectSummary) {
    setBusy(true);
    setError("");
    try {
      const opened = await projectApi.openProject({ rootPath: project.rootPath });
      await onOpened(opened);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to open project.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => !busy && onClose()} fullWidth maxWidth="sm">
      <DialogTitle>Open Existing Project</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {!busy && !error && projects.length === 0 && <Typography>No projects found in the projects folder. Change the folder in Settings to open projects elsewhere.</Typography>}
          <List>{projects.map((project) => <ListItemButton key={project.rootPath} disabled={busy} onClick={() => void openProject(project)}>
            <ListItemText primary={project.projectName} secondary={project.rootPath} />
          </ListItemButton>)}</List>
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={busy}>Cancel</Button></DialogActions>
    </Dialog>
  );
}
