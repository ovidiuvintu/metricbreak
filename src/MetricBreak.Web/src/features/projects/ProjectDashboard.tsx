import { useDomainPresentation } from "../../presentation/DomainPresentationProvider";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  CircularProgress,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Menu,
  MenuItem,
  TextField,
  Tooltip,
  Stack,
  Typography,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import AddIcon from "@mui/icons-material/Add";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import RefreshIcon from "@mui/icons-material/Refresh";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import { projectApi } from "./projectApi";
import type { ProjectSummary } from "./projectTypes";
import { CreateProjectDialog } from "./CreateProjectDialog";
import { OpenProjectDialog } from "./OpenProjectDialog";
import { InvestigationsHomePanel } from "../investigations/InvestigationsHomePanel";
import { useWorkspace } from "../../workspace/WorkspaceProvider";

interface ProjectDashboardProps {
  onOpenInvestigation?: (
    investigationId: string,
    projectId: string,
  ) => Promise<void>;
  openInvestigationBusy?: boolean;
}

export function ProjectDashboard({
  onOpenInvestigation,
  openInvestigationBusy = false,
}: ProjectDashboardProps) {
  const { domain, text: domainText } = useDomainPresentation();
  const { activeProject, setActiveProject, activateProject, confirmProjectChange, notifyProjectsChanged, projectListRevision } = useWorkspace();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [openOpen, setOpenOpen] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [projectMenu, setProjectMenu] = useState<{ anchor: HTMLElement; project: ProjectSummary } | null>(null);
  const [identityTarget, setIdentityTarget] = useState<ProjectSummary | null>(null);
  const [identityApi, setIdentityApi] = useState("");
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ProjectSummary | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [notice, setNotice] = useState<{ message: string; warning: boolean } | null>(null);
  const actionsBusy = closingId !== null || deleteBusy || openInvestigationBusy;

  const refresh = useCallback(async () => {
    setError("");
    try {
      const opened = await projectApi.getOpenProjects();
      const available = domain === "frac" ? await projectApi.getAvailableProjects() : [];
      setProjects([...new Map([...available, ...opened].map(project => [project.projectId, project])).values()]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : domainText("Unable to load projects."),
      );
      throw err;
    } finally {
      setLoading(false);
    }
  }, [domain, domainText]);

  useEffect(() => {
    // Initial loading errors are shown in the dashboard.
    void refresh().catch(() => {});
  }, [refresh, projectListRevision]);

  async function closeProject(projectId: string) {
    setClosingId(projectId);
    setError("");

    try {
      if (activeProject?.projectId === projectId && !await confirmProjectChange()) return;
      await projectApi.closeProject(projectId);
      if (activeProject?.projectId === projectId) setActiveProject(null);
      else notifyProjectsChanged();
      await refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : domainText("Unable to close project."),
      );
    } finally {
      setClosingId(null);
    }
  }

  async function openSavedProject(project: ProjectSummary) {
    setClosingId(project.projectId);
    setError("");
    try {
      if (!await confirmProjectChange()) return;
      await activateProject(await projectApi.openProject({ rootPath: project.rootPath }));
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : domainText("Unable to open project.")); }
    finally { setClosingId(null); }
  }

  async function deleteProject() {
    if (!deleteTarget || confirmation !== "DELETE" || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    setNotice(null);
    try {
      const result = await projectApi.deleteProject(deleteTarget, confirmation);
      const projectId = deleteTarget.projectId;
      // The workspace owns the active replay session and releases it when
      // its context changes. Do not close unrelated sessions.
      if (activeProject?.projectId === projectId) setActiveProject(null);
      else notifyProjectsChanged();
      setProjects((previous) => previous.filter((project) => project.projectId !== projectId));
      setDeleteTarget(null);
      setConfirmation("");
      setNotice({
        warning: Boolean(result.cleanupWarning),
        message: result.cleanupWarning ?? (result.projectFolderRetained
          ? domainText("Project deleted. Files outside its .metricbreak folder were preserved.")
          : domainText("Project deleted.")),
      });
      await refresh().catch(() => {});
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : domainText("Unable to delete project."));
    } finally {
      setDeleteBusy(false);
    }
  }

  function cancelDeletion() {
    if (deleteBusy) return;
    setDeleteTarget(null);
    setConfirmation("");
    setDeleteError("");
  }

  async function copyPath(project: ProjectSummary) {
    setProjectMenu(null);
    try {
      await navigator.clipboard.writeText(project.rootPath);
      setNotice({ warning: false, message: domainText("Project folder path copied.") });
    } catch {
      setNotice({ warning: true, message: domainText("Unable to copy automatically. Select and copy the folder path shown on the project card.") });
    }
  }

  return (
    <Stack spacing={3}>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 2,
        }}
      >
        <Box>
          <Typography variant="h6">{domainText("Project Workspace")}</Typography>
          <Typography variant="body2" color="text.secondary">
            Manage recorded time-series investigations.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1}>
          <Button
            startIcon={<RefreshIcon />}
            onClick={() => void refresh().catch(() => {})}
          >
            Refresh
          </Button>
          <Button
            variant="outlined"
            startIcon={<FolderOpenIcon />}
            onClick={() => setOpenOpen(true)}
          >
            Open
          </Button>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setCreateOpen(true)}
          >{domainText("New Project")}</Button>
        </Stack>
      </Box>

      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity={notice.warning ? "warning" : "success"} onClose={() => setNotice(null)}>{notice.message}</Alert>}

      {loading ? (
        <CircularProgress />
      ) : projects.length === 0 ? (
        <Card variant="outlined">
          <CardContent sx={{ py: 5, textAlign: "center" }}>
            <Typography variant="h6">{domainText("No open projects")}</Typography>
            <Typography color="text.secondary">{domainText("Create a new project or open an existing one.")}</Typography>
          </CardContent>
        </Card>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "1fr",
              md: "repeat(2, minmax(0, 1fr))",
            },
            gap: 2,
          }}
        >
          {projects.map((project) => (
            <Card key={project.projectId} variant="outlined">
              <CardContent>
                <Typography variant="h6">
                  {project.projectName}
                </Typography>
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ overflowWrap: "anywhere", mt: 1 }}
                >
                  {project.rootPath}
                </Typography>
                <Typography sx={{ mt: 2 }}>
                  {domain === "frac" && `Treatments: ${project.recordingCount ?? 0} · `}Investigations: {project.investigationCount}
                  {domain === "frac" && project.projectId === activeProject?.projectId && (
                    <>
                      {" · "}
                      <Box component="span" sx={{ color: "success.main" }}>Active well</Box>
                    </>
                  )}
                </Typography>
                {onOpenInvestigation && project.investigationCount > 0 && (domain !== "frac" || activeProject?.projectId === project.projectId) && (
                  <Box sx={{ mt: 2 }}>
                    <InvestigationsHomePanel
                      title={`Investigations in ${project.projectName}`}
                      projectId={project.projectId}
                      limit={5}
                      showDelete
                      busy={openInvestigationBusy}
                      onOpen={onOpenInvestigation}
                    />
                  </Box>
                )}
              </CardContent>
              <CardActions>
                {domain === "frac" && activeProject?.projectId !== project.projectId ? <Button variant="outlined" disabled={actionsBusy} onClick={() => void openSavedProject(project)}>Open well</Button> : <Button
                  color="error"
                  disabled={actionsBusy}
                  onClick={() => void closeProject(project.projectId)}
                >
                  {closingId === project.projectId
                    ? "Closing..."
                    : domainText("Close Project")}
                </Button>}
                <Box sx={{ flex: 1 }} />
                <Tooltip title={domainText("Project actions")}>
                  <span>
                    <IconButton
                      aria-label={`${domainText("Project actions for ")}${project.projectName}`}
                      disabled={actionsBusy || (domain === "frac" && activeProject?.projectId !== project.projectId)}
                      onClick={(event) => setProjectMenu({ anchor: event.currentTarget, project })}
                    >
                      <MoreVertIcon />
                    </IconButton>
                  </span>
                </Tooltip>
              </CardActions>
            </Card>
          ))}
        </Box>
      )}

      <Menu
        anchorEl={projectMenu?.anchor}
        open={projectMenu !== null}
        onClose={() => setProjectMenu(null)}
      >
        {domain === "frac" && <MenuItem onClick={async () => {
          if (!projectMenu) return;
          const target = projectMenu.project;
          setProjectMenu(null); setIdentityTarget(target); setIdentityBusy(true); setIdentityError(""); setIdentityApi("");
          try { setIdentityApi((await projectApi.getWellIdentity(target.projectId)).apiUwi ?? ""); }
          catch (e) { setIdentityError(String(e)); } finally { setIdentityBusy(false); }
        }}>Edit well identity</MenuItem>}
        <MenuItem onClick={() => { if (projectMenu) void copyPath(projectMenu.project); }}>{domainText("Copy project folder path")}</MenuItem>
        <MenuItem onClick={() => {
          if (!projectMenu) return;
          const projectId = projectMenu.project.projectId;
          setProjectMenu(null);
          void closeProject(projectId);
        }}>{domainText("Close project")}</MenuItem>
        <MenuItem sx={{ color: "error.main" }} onClick={() => {
          if (!projectMenu) return;
          setDeleteTarget(projectMenu.project);
          setConfirmation("");
          setDeleteError("");
          setProjectMenu(null);
        }}>{domainText("Delete project…")}</MenuItem>
      </Menu>

      <ModalDialog open={identityTarget !== null} onClose={() => { if (!identityBusy) setIdentityTarget(null); }} fullWidth maxWidth="sm">
        <DialogTitle>Edit well identity</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <Typography>{identityTarget?.projectName}</Typography>
          {identityError && <Alert severity="error">{identityError}</Alert>}
          <TextField label="API / UWI" value={identityApi} disabled={identityBusy} onChange={e => { setIdentityApi(e.target.value); setIdentityError(""); }} />
        </Stack></DialogContent>
        <DialogActions><Button disabled={identityBusy} onClick={() => setIdentityTarget(null)}>Cancel</Button>
          <Button disabled={identityBusy || !!identityError} onClick={async () => {
            if (!identityTarget) return; setIdentityBusy(true);
            try { await projectApi.setWellIdentity(identityTarget.projectId, identityApi); setIdentityTarget(null); }
            catch (e) { setIdentityError(String(e)); } finally { setIdentityBusy(false); }
          }}>Save</Button></DialogActions>
      </ModalDialog>
      <ModalDialog open={deleteTarget !== null} onClose={cancelDeletion} fullWidth maxWidth="sm">
        <DialogTitle>{domainText("Delete project?")}</DialogTitle>
        <DialogContent>
          {deleteTarget && <>
            <DialogContentText sx={{ overflowWrap: "anywhere" }}>
              Permanently delete "{deleteTarget.projectName}" at {deleteTarget.rootPath}?
            </DialogContentText>
            <DialogContentText sx={{ mt: 2 }}>{domainText("Saved investigations, bookmarks, revisions and archived recording copies in the project's .metricbreak folder will be deleted. Other files, including original CSVs outside that folder, will be preserved. An empty project folder will be removed.")}</DialogContentText>
            {activeProject?.projectId === deleteTarget.projectId &&
              <Alert severity="warning" sx={{ mt: 2 }}>The current investigation will close and unsaved changes will be lost. Cancel to save or export your work first.</Alert>}
            {deleteError && <Alert severity="error" sx={{ mt: 2 }}>{deleteError}</Alert>}
            <TextField
              fullWidth
              sx={{ mt: 2 }}
              label="Type DELETE to confirm"
              autoComplete="off"
              value={confirmation}
              disabled={deleteBusy}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </>}
        </DialogContent>
        <DialogActions>
          <Button onClick={cancelDeletion} disabled={deleteBusy}>Cancel</Button>
          <Button color="error" variant="contained" disabled={deleteBusy || confirmation !== "DELETE"} onClick={() => void deleteProject()}>
            {deleteBusy ? "Deleting…" : domainText("Delete project")}
          </Button>
        </DialogActions>
      </ModalDialog>

      <CreateProjectDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        beforeChange={confirmProjectChange}
        onCreated={async (project) => {
          await activateProject(project);
          await refresh();
        }}
      />

      <OpenProjectDialog
        open={openOpen}
        onClose={() => setOpenOpen(false)}
        beforeChange={confirmProjectChange}
        onOpened={async (project) => {
          await activateProject(project);
          await refresh();
        }}
      />
    </Stack>
  );
}
