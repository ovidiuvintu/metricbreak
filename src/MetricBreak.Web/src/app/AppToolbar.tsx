import { useDomainText } from "../presentation/DomainPresentationProvider";
import { useEffect, useState } from "react";
import {
  Alert,
  AppBar,
  Box,
  Breadcrumbs,
  Button,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  IconButton,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  Toolbar,
  Tooltip,
  Typography,
} from "@mui/material";
import { ModalDialog } from "../shared/ModalDialog";

import MenuIcon from "@mui/icons-material/Menu";
import { useTheme } from "@mui/material/styles";

import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";

import { useWorkspace } from "../workspace/WorkspaceProvider";
import { projectApi } from "../features/projects/projectApi";
import type { ProjectSummary } from "../features/projects/projectTypes";
import { CreateProjectDialog } from "../features/projects/CreateProjectDialog";
import { OpenProjectDialog } from "../features/projects/OpenProjectDialog";

interface AppToolbarProps {
  onToggleTheme: () => void;
  onOpenSidebar: () => void;
}

export function AppToolbar({
  onToggleTheme,
  onOpenSidebar,
}: AppToolbarProps) {
  const domainText = useDomainText();
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const {
    context,
    activeProject,
    projectInvestigations,
    projectListRevision,
    notifyProjectsChanged,
    setActiveProject,
    activateProject,
    confirmProjectChange,
  } = useWorkspace();
  const [projectMenuAnchor, setProjectMenuAnchor] = useState<HTMLElement | null>(null);
  const [openProjects, setOpenProjects] = useState<ProjectSummary[]>([]);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [openOpen, setOpenOpen] = useState(false);
  const [closeListOpen, setCloseListOpen] = useState(false);
  const [closeTarget, setCloseTarget] = useState<ProjectSummary | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void projectApi.getOpenProjects()
      .then((projects) => {
        if (!cancelled) {
          setOpenProjects(projects);
          setProjectError(null);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setProjectError(error instanceof Error ? error.message : domainText("Unable to load open projects."));
      });
    return () => {
      cancelled = true;
    };
  }, [projectListRevision, domainText]);

  const openProjectMenu = async (anchor: HTMLElement) => {
    setProjectMenuAnchor(anchor);
    try {
      setOpenProjects(await projectApi.getOpenProjects());
      setProjectError(null);
    } catch (error: unknown) {
      setProjectError(error instanceof Error ? error.message : domainText("Unable to load open projects."));
    }
  };

  const closeProject = async () => {
    if (!closeTarget || closeBusy) return;
    setCloseBusy(true);
    setProjectError(null);
    try {
      if (activeProject?.projectId === closeTarget.projectId && confirmProjectChange && !await confirmProjectChange()) return;
      await projectApi.closeProject(closeTarget.projectId);
      setOpenProjects((projects) => projects.filter((project) => project.projectId !== closeTarget.projectId));
      if (activeProject?.projectId === closeTarget.projectId) setActiveProject(null);
      else notifyProjectsChanged();
      setCloseTarget(null);
    } catch (error: unknown) {
      setProjectError(error instanceof Error ? error.message : domainText("Unable to close project."));
    } finally {
      setCloseBusy(false);
    }
  };

  const restoredProject = context.projectId
    ? openProjects.find((project) => project.projectId === context.projectId)
    : null;
  const projectLabel =
    activeProject?.projectName?.trim()
    || context.projectName?.trim()
    || restoredProject?.projectName?.trim()
    || (openProjects.length === 1 ? openProjects[0].projectName?.trim() : null)
    || null;

  const investigationLabel =
    context.investigationName?.trim()
    || projectInvestigations.find((item) => item.investigationId === context.investigationId)?.recordingName
    || null;

  return (
    <AppBar
      position="static"
      elevation={0}
      sx={{
        bgcolor: "background.paper",
        color: "text.primary",
        borderBottom: 1,
        borderColor: "divider",
      }}
    >
      <Toolbar sx={{ minHeight: 64, gap: 1 }}>
        <IconButton
          onClick={onOpenSidebar}
          aria-label="Open navigation"
          edge="start"
          sx={{ display: { xs: "inline-flex", md: "none" } }}
        >
          <MenuIcon />
        </IconButton>

        <Breadcrumbs
          aria-label="Workspace"
          sx={{ minWidth: 0, flex: 1, "& .MuiBreadcrumbs-ol": { flexWrap: "nowrap" } }}
        >
          <Typography variant="h6" sx={{ fontWeight: 700, color: "primary.main" }}>
            MetricBreak
          </Typography>
          <Typography
            component="button"
            aria-haspopup="menu"
            aria-expanded={Boolean(projectMenuAnchor)}
            onClick={(event) => void openProjectMenu(event.currentTarget)}
            aria-label={`${domainText("Project - ")}${projectLabel ?? domainText("Select project")}${investigationLabel ? `, Investigation - ${investigationLabel}` : ""}`}
            sx={{
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: 14,
              fontWeight: 600,
              border: 0,
              bgcolor: "transparent",
              color: "inherit",
              cursor: "pointer",
              p: 0,
            }}
          >{domainText("Project - ")}{projectLabel ?? domainText("Select project")}
            {investigationLabel && ` / Investigation - ${investigationLabel}`}
          </Typography>
        </Breadcrumbs>

        <Tooltip title={isDark ? "Switch to light mode" : "Switch to dark mode"}>
          <IconButton
            onClick={onToggleTheme}
            color="primary"
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {isDark ? <LightModeOutlinedIcon /> : <DarkModeOutlinedIcon />}
          </IconButton>
        </Tooltip>
      </Toolbar>

      <Menu
        anchorEl={projectMenuAnchor}
        open={Boolean(projectMenuAnchor)}
        onClose={() => setProjectMenuAnchor(null)}
      >
        {projectError && <Box sx={{ px: 2, py: 1 }}><Alert severity="error">{projectError}</Alert></Box>}
        {!projectError && openProjects.length === 0 && (
          <MenuItem disabled>{domainText("No open projects")}</MenuItem>
        )}
        {openProjects.map((project) => (
          <MenuItem
            key={project.projectId}
            selected={project.projectId === activeProject?.projectId}
            onClick={() => {
              setProjectMenuAnchor(null);
              if (project.projectId !== activeProject?.projectId) {
                void (async () => {
                  try {
                    if (!confirmProjectChange || await confirmProjectChange()) {
                      if (activateProject) await activateProject(project); else setActiveProject(project);
                    }
                  } catch (error) { setProjectError(error instanceof Error ? error.message : domainText("Unable to open project.")); }
                })();
              }
            }}
          >
            <ListItemText primary={project.projectName} secondary={project.rootPath} sx={{ overflowWrap: "anywhere" }} />
          </MenuItem>
        ))}
        <Divider />
        <MenuItem disabled={openProjects.length === 0 || Boolean(projectError)} onClick={() => { setProjectMenuAnchor(null); setCloseListOpen(true); }}>{domainText("Close project…")}</MenuItem>
        <MenuItem onClick={() => { setProjectMenuAnchor(null); setOpenOpen(true); }}>{domainText("Open project…")}</MenuItem>
        <MenuItem onClick={() => { setProjectMenuAnchor(null); setCreateOpen(true); }}>{domainText("New project…")}</MenuItem>
      </Menu>

      <ModalDialog open={closeListOpen} onClose={() => { if (!closeBusy) { setCloseListOpen(false); setCloseTarget(null); setProjectError(null); } }} fullWidth maxWidth="sm">
        <DialogTitle>{closeTarget ? domainText("Close project?") : domainText("Close a project")}</DialogTitle>
        <DialogContent>
          {projectError && <Alert severity="error" sx={{ mb: 2 }}>{projectError}</Alert>}
          {closeTarget ? <DialogContentText>
            Close {closeTarget.projectName}?{closeTarget.projectId === context.projectId && context.sessionId
              ? domainText(" The current recording will be closed and any unsaved investigation changes will be lost.")
              : domainText(" The project files will not be deleted.")}
          </DialogContentText> : <Stack spacing={1}>
            {openProjects.map((project) => <Box key={project.projectId} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <ListItemText primary={project.projectName} secondary={project.rootPath} sx={{ overflowWrap: "anywhere" }} />
              <Button color="error" aria-label={`Close ${project.projectName}`} onClick={() => setCloseTarget(project)}>Close</Button>
            </Box>)}
            {openProjects.length === 0 && <Typography>{domainText("No open projects.")}</Typography>}
          </Stack>}
        </DialogContent>
        <DialogActions>
          <Button disabled={closeBusy} onClick={() => { if (closeTarget) { setCloseTarget(null); setProjectError(null); } else setCloseListOpen(false); }}>
            {closeTarget ? "Back" : "Done"}
          </Button>
          {closeTarget && <Button color="error" disabled={closeBusy} onClick={() => void closeProject()}>{closeBusy ? "Closing..." : domainText("Close project")}</Button>}
        </DialogActions>
      </ModalDialog>

      <OpenProjectDialog
        open={openOpen}
        onClose={() => setOpenOpen(false)}
        beforeChange={confirmProjectChange}
        onOpened={activateProject ?? setActiveProject}
      />
      <CreateProjectDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        beforeChange={confirmProjectChange}
        onCreated={activateProject ?? setActiveProject}
      />
    </AppBar>
  );
}
