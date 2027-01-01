import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useEffect, useState } from "react";
import { Alert, Box, Button, DialogActions, DialogContent, DialogTitle, List, ListItemButton, ListItemText, Stack, TextField, Typography } from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import { projectApi } from "./projectApi";
import type { ProjectSummary } from "./projectTypes";

interface Props {
  open: boolean;
  onClose: () => void;
  beforeChange?: () => Promise<boolean>;
  onOpened: (project: ProjectSummary) => void | Promise<void>;
}

export function OpenProjectDialog({ open, onClose, onOpened, beforeChange }: Props) {
  const domainText = useDomainText();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [listError, setListError] = useState("");
  const [openError, setOpenError] = useState("");
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState(false);
  const [showFolderField, setShowFolderField] = useState(false);
  const [folder, setFolder] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setListError("");
    setOpenError("");
    setShowFolderField(false);
    setFolder("");
    void projectApi.getAvailableProjects().then((items) => {
      if (active) setProjects(items);
    }).catch((failure: unknown) => {
      if (active) {
        setProjects([]);
        setListError(failure instanceof Error ? failure.message : domainText("Unable to list projects."));
      }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, domainText]);

  async function openProject(rootPath: string) {
    setOpening(true);
    setOpenError("");
    try {
      if (beforeChange && !await beforeChange()) return;
      const opened = await projectApi.openProject({ rootPath });
      await onOpened(opened);
      onClose();
    } catch (failure) {
      setOpenError(failure instanceof Error ? failure.message : domainText("Unable to open project."));
    } finally {
      setOpening(false);
    }
  }

  return (
    <ModalDialog open={open} onClose={() => !opening && onClose()} fullWidth maxWidth="sm">
      <DialogTitle>{domainText("Open Existing Project")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {listError && <Alert severity="error">{listError}</Alert>}
          {openError && <Alert severity="error">{openError}</Alert>}
          {loading && <Typography role="status">{domainText("Loading projects…")}</Typography>}
          {!loading && !listError && projects.length === 0 && (
            <Typography>{domainText("No projects found in the default projects folder.")}</Typography>
          )}
          {!loading && projects.length > 0 && (
            <List>{projects.map((project) => <ListItemButton key={project.rootPath} disabled={opening} onClick={() => void openProject(project.rootPath)}>
              <ListItemText primary={project.projectName} secondary={project.rootPath} />
            </ListItemButton>)}</List>
          )}
          {showFolderField ? (
            <Box component="form" onSubmit={(event) => {
              event.preventDefault();
              if (!opening && folder.trim()) void openProject(folder.trim());
            }}>
              <Stack spacing={1} sx={{ alignItems: "flex-start" }}>
                <TextField
                  autoFocus
                  fullWidth
                  label={domainText("Project folder path")}
                  helperText={domainText("Enter the full path to the existing project folder on the machine running MetricBreak.")}
                  value={folder}
                  disabled={opening}
                  onChange={(event) => {
                    setFolder(event.target.value);
                    setOpenError("");
                  }}
                />
                <Button type="submit" variant="contained" disabled={opening || !folder.trim()}>{domainText("Open project")}</Button>
              </Stack>
            </Box>
          ) : (
            <Button sx={{ alignSelf: "flex-start" }} disabled={opening} onClick={() => setShowFolderField(true)}>
              Open from another folder
            </Button>
          )}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={opening}>Cancel</Button></DialogActions>
    </ModalDialog>
  );
}
