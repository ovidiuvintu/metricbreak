import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, FormHelperText, InputLabel, MenuItem, Select, Stack, TextField } from "@mui/material";
import type { ProjectSummary } from "../projects/projectTypes";

interface SaveInvestigationDialogProps {
  open: boolean;
  updating: boolean;
  busy: boolean;
  projects: ProjectSummary[];
  projectId: string;
  newProjectDestination: string;
  newProjectName: string;
  newProjectRoot: string;
  name: string;
  description: string;
  recordingName?: string | null;
  error: string | null;
  onProjectIdChange: (value: string) => void;
  onNewProjectNameChange: (value: string) => void;
  onNewProjectRootChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function SaveInvestigationDialog({
  open, updating, busy, projects, projectId, newProjectDestination,
  newProjectName, newProjectRoot, name, description, recordingName, error,
  onProjectIdChange, onNewProjectNameChange, onNewProjectRootChange,
  onNameChange, onDescriptionChange, onClose, onSave,
}: SaveInvestigationDialogProps) {
  const title = updating ? "Save investigation" : "Save as investigation";
  return (
    <Dialog open={open} onClose={onClose}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent sx={{ pt: 1.5, minWidth: 360 }}>
        <Stack spacing={1.5} sx={{ mt: 0.5 }}>
          <FormControl size="small" fullWidth>
            <InputLabel id="save-investigation-project-label" shrink>Project</InputLabel>
            <Select
              labelId="save-investigation-project-label"
              label="Project"
              displayEmpty
              value={projectId}
              onChange={(event) => onProjectIdChange(event.target.value)}
            >
              <MenuItem value="">No project</MenuItem>
              {projects.map((project) => (
                <MenuItem key={project.projectId} value={project.projectId}>{project.projectName}</MenuItem>
              ))}
              <MenuItem value={newProjectDestination}>New project…</MenuItem>
            </Select>
            <FormHelperText>Optional. No project keeps this investigation in the workspace list.</FormHelperText>
          </FormControl>
          {projectId === newProjectDestination && (
            <>
              <TextField size="small" label="Project name" value={newProjectName}
                onChange={(event) => onNewProjectNameChange(event.target.value)} disabled={busy} fullWidth />
              <TextField size="small" label="Root directory" value={newProjectRoot}
                onChange={(event) => onNewProjectRootChange(event.target.value)}
                placeholder="C:\MetricBreak\Projects\MyProject"
                helperText="Folder on the machine running the MetricBreak API." disabled={busy} fullWidth />
            </>
          )}
          <TextField size="small" label="Investigation name" value={name}
            onChange={(event) => onNameChange(event.target.value)}
            placeholder={recordingName?.replace(/\.csv$/i, "") || "Investigation"} fullWidth />
          <TextField size="small" label="Description (optional)" value={description}
            onChange={(event) => onDescriptionChange(event.target.value)}
            placeholder="What did you find?" fullWidth multiline minRows={2} />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={onSave} disabled={busy}>{busy ? "Saving..." : title}</Button>
      </DialogActions>
    </Dialog>
  );
}
