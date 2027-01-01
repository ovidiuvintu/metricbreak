import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { Alert, Button, DialogActions, DialogContent, DialogTitle, FormControl, FormHelperText, InputLabel, MenuItem, Select, Stack, TextField } from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import type { ProjectSummary } from "../projects/projectTypes";

interface SaveInvestigationDialogProps {
  open: boolean;
  updating: boolean;
  busy: boolean;
  projects: ProjectSummary[];
  restrictToActiveProject?: boolean;
  projectId: string;
  newProjectDestination: string;
  newProjectName: string;
  name: string;
  description: string;
  recordingName?: string | null;
  error: string | null;
  onProjectIdChange: (value: string) => void;
  onNewProjectNameChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function SaveInvestigationDialog({
  open, updating, busy, projects, projectId, newProjectDestination, restrictToActiveProject = false,
  newProjectName, name, description, recordingName, error,
  onProjectIdChange, onNewProjectNameChange,
  onNameChange, onDescriptionChange, onClose, onSave,
}: SaveInvestigationDialogProps) {
  const domainText = useDomainText();
  const title = updating ? "Save investigation" : "Save as investigation";
  return (
    <ModalDialog open={open} onClose={onClose}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent sx={{ pt: 1.5, minWidth: 360 }}>
        <Stack spacing={1.5} sx={{ mt: 0.5 }}>
          <FormControl size="small" fullWidth>
            <InputLabel id="save-investigation-project-label" shrink>{domainText("Project")}</InputLabel>
            <Select
              labelId="save-investigation-project-label"
              label={domainText("Project")}
              displayEmpty
              value={projectId}
              onChange={(event) => onProjectIdChange(event.target.value)}
            >
              {!restrictToActiveProject && <MenuItem value="">{domainText("No project")}</MenuItem>}
              {projects.map((project) => (
                <MenuItem key={project.projectId} value={project.projectId}>{project.projectName}</MenuItem>
              ))}
              {!restrictToActiveProject && <MenuItem value={newProjectDestination}>{domainText("New project…")}</MenuItem>}
            </Select>
            <FormHelperText>{restrictToActiveProject ? "Saved in the active well." : domainText("No project saves this investigation on its own. Choose a project to keep it with that project.")}</FormHelperText>
          </FormControl>
          {projectId === newProjectDestination && (
            <>
              <TextField size="small" label={domainText("Project name")} value={newProjectName}
                onChange={(event) => onNewProjectNameChange(event.target.value)} disabled={busy} fullWidth />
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
    </ModalDialog>
  );
}
