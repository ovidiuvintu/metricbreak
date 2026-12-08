import { useEffect, useState } from "react";
import { Alert, Autocomplete, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Stack, TextField, Typography } from "@mui/material";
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
        setListError(failure instanceof Error ? failure.message : "Unable to load projects.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, retry]);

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
      setError("Enter a project name.");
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
      setError(failure instanceof Error ? failure.message : "Unable to select a project.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle>Choose a project</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography color="text.secondary">Choose where to save this investigation, or create a new project.</Typography>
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
            renderInput={(params) => <TextField {...params} label="Existing project" placeholder="Search projects" helperText="Projects in your configured folder and currently open projects" slotProps={{ ...params.slotProps, input: { ...params.slotProps.input, endAdornment: <>{loading && <CircularProgress size={18} />}{params.slotProps.input.endAdornment}</> } }} />}
          />
          {listError && <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => setRetry((value) => value + 1)}>Retry</Button>}>{listError}</Alert>}
          <Button variant="outlined" startIcon={<FolderOpenIcon />} disabled={busy || !selected} onClick={() => void submit("open")}>Open selected project</Button>
          <Divider>or</Divider>
          <TextField label="New project name" value={name} disabled={busy} onChange={(event) => { setName(event.target.value); setError(""); }} onKeyDown={(event) => { if (event.key === "Enter" && name.trim() && !busy) { event.preventDefault(); void submit("create"); } }} fullWidth />
          <Button variant="contained" startIcon={<AddIcon />} disabled={busy || !name.trim()} onClick={() => void submit("create")}>Create project</Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={close} disabled={busy}>Cancel</Button></DialogActions>
    </Dialog>
  );
}
