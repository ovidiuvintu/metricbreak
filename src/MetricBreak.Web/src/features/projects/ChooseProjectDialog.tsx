import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useEffect, useState } from "react";
import { Alert, Autocomplete, Box, Button, CircularProgress, DialogActions, DialogContent, DialogTitle, Divider, Stack, TextField, Tooltip, Typography } from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import AddIcon from "@mui/icons-material/Add";
import { projectApi } from "./projectApi";
import type { ProjectSummary } from "./projectTypes";

interface Props {
  open: boolean;
  onClose: () => void;
  onSelected: (project: ProjectSummary) => void | Promise<void>;
}

export function ChooseProjectDialog({ open, onClose, onSelected }: Props) {
  const domainText = useDomainText();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selected, setSelected] = useState<ProjectSummary | null>(null);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listError, setListError] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setListError("");
    void Promise.all([projectApi.getAvailableProjects(), projectApi.getOpenProjects()])
      .then(([available, opened]) => {
        if (!active) return;
        const byPath = new Map([...available, ...opened].map((project) => [project.rootPath, project]));
        setProjects([...byPath.values()].sort((a, b) => a.projectName.localeCompare(b.projectName)));
      })
      .catch((failure: unknown) => {
        if (!active) return;
        setProjects([]);
        setListError(failure instanceof Error ? failure.message : domainText("Unable to load projects."));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, retry, domainText]);

  function close() {
    if (busy) return;
    setSelected(null);
    setProjects([]);
    setName("");
    setError("");
    setListError("");
    onClose();
  }

  async function submit(kind: "open" | "create") {
    if (kind === "open" && !selected) return;
    if (kind === "create" && !name.trim()) {
      setError(domainText("Enter a project name."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const project = kind === "open" && selected
        ? await projectApi.openProject({ rootPath: selected.rootPath })
        : await projectApi.createProject({ projectName: name.trim() });
      await onSelected(project);
      setSelected(null);
      setProjects([]);
      setName("");
      setListError("");
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : domainText("Unable to select a project."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle>{domainText("Choose a project")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography color="text.secondary">{domainText("Choose where to save this investigation, or create a new project.")}</Typography>
          <Tooltip describeChild disableInteractive title={domainText("Search projects in the configured projects folder and currently open projects. Change the projects folder in Settings to find projects elsewhere.")}>
            <Autocomplete
              options={projects}
              value={selected}
              onChange={(_, project) => { setSelected(project); setError(""); }}
              getOptionLabel={(project) => project.projectName}
              isOptionEqualToValue={(option, value) => option.rootPath === value.rootPath}
              disabled={busy || loading || Boolean(listError)}
              loading={loading}
              noOptionsText="No projects found in the projects folder"
              renderOption={(props, project) => {
                const { key, ...optionProps } = props;
                return <Box component="li" key={key} {...optionProps}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography>{project.projectName}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>{project.rootPath}</Typography>
                  </Box>
                </Box>;
              }}
              renderInput={(params) => <TextField {...params} label={domainText("Existing project")} placeholder={domainText("Search projects")} helperText={domainText("Projects in your configured folder and currently open projects")} slotProps={{ ...params.slotProps, input: { ...params.slotProps.input, endAdornment: <>{loading && <CircularProgress size={18} />}{params.slotProps.input.endAdornment}</> } }} />}
            />
          </Tooltip>
          {listError && <Alert severity="error" action={<Tooltip describeChild title={domainText("Try loading the project list again.")}><Button color="inherit" size="small" onClick={() => setRetry((value) => value + 1)}>Retry</Button></Tooltip>}>{listError}</Alert>}
          <Tooltip describeChild title={busy ? domainText("A project operation is in progress.") : selected ? domainText("Open the selected project for this investigation.") : domainText("Select an existing project first.")}>
            <span tabIndex={!busy && !selected ? 0 : undefined} role={!busy && !selected ? "group" : undefined} aria-label={!busy && !selected ? domainText("Open selected project unavailable. Select an existing project first.") : undefined}>
              <Button fullWidth variant="outlined" startIcon={<FolderOpenIcon />} disabled={busy || !selected} onClick={() => void submit("open")}>{domainText("Open selected project")}</Button>
            </span>
          </Tooltip>
          <Divider>or</Divider>
          <Tooltip describeChild disableInteractive title={domainText("Enter a name for a new project in the configured projects folder.")}>
            <TextField label={domainText("New project name")} value={name} disabled={busy} onChange={(event) => { setName(event.target.value); setError(""); }} onKeyDown={(event) => { if (event.key === "Enter" && name.trim() && !busy) { event.preventDefault(); void submit("create"); } }} fullWidth />
          </Tooltip>
          <Tooltip describeChild title={busy ? domainText("A project operation is in progress.") : name.trim() ? domainText("Create the project and use it for this investigation.") : domainText("Enter a project name first.")}>
            <span tabIndex={!busy && !name.trim() ? 0 : undefined} role={!busy && !name.trim() ? "group" : undefined} aria-label={!busy && !name.trim() ? domainText("Create project unavailable. Enter a project name first.") : undefined}>
              <Button fullWidth variant="contained" startIcon={<AddIcon />} disabled={busy || !name.trim()} onClick={() => void submit("create")}>{domainText("Create project")}</Button>
            </span>
          </Tooltip>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions><Tooltip describeChild title={domainText("Close without choosing a project.")}><span><Button onClick={close} disabled={busy}>Cancel</Button></span></Tooltip></DialogActions>
    </ModalDialog>
  );
}
