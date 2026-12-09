import { useEffect, useState } from "react";
import {
  AppBar,
  Breadcrumbs,
  Divider,
  IconButton,
  Menu,
  MenuItem,
  Toolbar,
  Tooltip,
  Typography,
} from "@mui/material";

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
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const {
    context,
    activeProject,
    projectInvestigations,
    setActiveProject,
  } = useWorkspace();
  const [projectMenuAnchor, setProjectMenuAnchor] = useState<HTMLElement | null>(null);
  const [openProjects, setOpenProjects] = useState<ProjectSummary[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [openOpen, setOpenOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void projectApi.getOpenProjects()
      .then((projects) => {
        if (!cancelled) setOpenProjects(projects);
      })
      .catch(() => {
        if (!cancelled) setOpenProjects(activeProject ? [activeProject] : []);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProject]);

  const openProjectMenu = async (anchor: HTMLElement) => {
    setProjectMenuAnchor(anchor);
    try {
      setOpenProjects(await projectApi.getOpenProjects());
    } catch {
      setOpenProjects(activeProject ? [activeProject] : []);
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
            role="status"
            onClick={(event) => void openProjectMenu(event.currentTarget)}
            aria-label={`Project - ${projectLabel ?? "Select project"}${investigationLabel ? `, Investigation - ${investigationLabel}` : ""}`}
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
          >
            Project - {projectLabel ?? "Select project"}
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
        {openProjects.length === 0 && (
          <MenuItem disabled>No open projects</MenuItem>
        )}
        {openProjects.map((project) => (
          <MenuItem
            key={project.projectId}
            selected={project.projectId === activeProject?.projectId}
            onClick={() => {
              setProjectMenuAnchor(null);
              if (project.projectId !== activeProject?.projectId) {
                setActiveProject(project);
              }
            }}
          >
            {project.projectName}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={() => { setProjectMenuAnchor(null); setOpenOpen(true); }}>
          Open project…
        </MenuItem>
        <MenuItem onClick={() => { setProjectMenuAnchor(null); setCreateOpen(true); }}>
          New project…
        </MenuItem>
      </Menu>

      <OpenProjectDialog
        open={openOpen}
        onClose={() => setOpenOpen(false)}
        onOpened={(project) => setActiveProject(project)}
      />
      <CreateProjectDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(project) => setActiveProject(project)}
      />
    </AppBar>
  );
}
