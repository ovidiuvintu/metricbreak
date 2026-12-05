import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { AppBar, Box, Breadcrumbs, Button, Divider, IconButton, Menu, MenuItem, Toolbar, Tooltip, Typography, } from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import { useTheme } from "@mui/material/styles";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { projectApi } from "../features/projects/projectApi";
import { CreateProjectDialog } from "../features/projects/CreateProjectDialog";
import { OpenProjectDialog } from "../features/projects/OpenProjectDialog";
export function AppToolbar({ onToggleTheme, onOpenSidebar, }) {
    const theme = useTheme();
    const isDark = theme.palette.mode === "dark";
    const { context, activeProject, projectInvestigations, setActiveProject, requestOpenInvestigation, } = useWorkspace();
    const [projectMenuAnchor, setProjectMenuAnchor] = useState(null);
    const [investigationMenuAnchor, setInvestigationMenuAnchor] = useState(null);
    const [openProjects, setOpenProjects] = useState([]);
    const [createOpen, setCreateOpen] = useState(false);
    const [openOpen, setOpenOpen] = useState(false);
    const openProjectMenu = async (anchor) => {
        setProjectMenuAnchor(anchor);
        try {
            setOpenProjects(await projectApi.getOpenProjects());
        }
        catch {
            setOpenProjects(activeProject ? [activeProject] : []);
        }
    };
    const investigationLabel = context.investigationName?.trim()
        || projectInvestigations.find((item) => item.investigationId === context.investigationId)?.recordingName
        || null;
    return (_jsxs(AppBar, { position: "static", elevation: 0, sx: {
            bgcolor: "background.paper",
            color: "text.primary",
            borderBottom: 1,
            borderColor: "divider",
        }, children: [_jsxs(Toolbar, { sx: { minHeight: 64, gap: 1 }, children: [_jsx(IconButton, { onClick: onOpenSidebar, "aria-label": "Open navigation", edge: "start", sx: { display: { xs: "inline-flex", md: "none" } }, children: _jsx(MenuIcon, {}) }), _jsxs(Breadcrumbs, { "aria-label": "Workspace", sx: { minWidth: 0, flex: 1, "& .MuiBreadcrumbs-ol": { flexWrap: "nowrap" } }, children: [_jsx(Typography, { variant: "h6", sx: { fontWeight: 700, color: "primary.main" }, children: "MetricBreak" }), _jsx(Button, { color: "inherit", size: "small", endIcon: _jsx(ArrowDropDownIcon, {}), onClick: (event) => void openProjectMenu(event.currentTarget), "aria-haspopup": "menu", "aria-label": activeProject ? `Active project ${activeProject.projectName}` : "Select a project", sx: { textTransform: "none", maxWidth: { xs: 140, sm: 240 }, fontWeight: 600 }, children: _jsx(Box, { component: "span", sx: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: activeProject?.projectName ?? "Select project" }) }), investigationLabel && (_jsx(Button, { color: "inherit", size: "small", endIcon: _jsx(ArrowDropDownIcon, {}), onClick: (event) => setInvestigationMenuAnchor(event.currentTarget), "aria-haspopup": "menu", "aria-label": `Active investigation ${investigationLabel}`, sx: {
                                    textTransform: "none",
                                    maxWidth: { xs: 120, sm: 280 },
                                    color: "text.secondary",
                                    display: { xs: "none", sm: "inline-flex" },
                                }, children: _jsx(Box, { component: "span", sx: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: investigationLabel }) }))] }), _jsx(Tooltip, { title: isDark ? "Switch to light mode" : "Switch to dark mode", children: _jsx(IconButton, { onClick: onToggleTheme, color: "primary", "aria-label": isDark ? "Switch to light mode" : "Switch to dark mode", children: isDark ? _jsx(LightModeOutlinedIcon, {}) : _jsx(DarkModeOutlinedIcon, {}) }) })] }), _jsxs(Menu, { anchorEl: projectMenuAnchor, open: Boolean(projectMenuAnchor), onClose: () => setProjectMenuAnchor(null), children: [openProjects.length === 0 && (_jsx(MenuItem, { disabled: true, children: "No open projects" })), openProjects.map((project) => (_jsx(MenuItem, { selected: project.projectId === activeProject?.projectId, onClick: () => {
                            setProjectMenuAnchor(null);
                            if (project.projectId !== activeProject?.projectId) {
                                setActiveProject(project);
                            }
                        }, children: project.projectName }, project.projectId))), _jsx(Divider, {}), _jsx(MenuItem, { onClick: () => { setProjectMenuAnchor(null); setOpenOpen(true); }, children: "Open project\u2026" }), _jsx(MenuItem, { onClick: () => { setProjectMenuAnchor(null); setCreateOpen(true); }, children: "New project\u2026" })] }), _jsxs(Menu, { anchorEl: investigationMenuAnchor, open: Boolean(investigationMenuAnchor), onClose: () => setInvestigationMenuAnchor(null), children: [projectInvestigations.length === 0 && (_jsx(MenuItem, { disabled: true, children: "No investigations in this project" })), projectInvestigations.map((investigation) => (_jsx(MenuItem, { selected: investigation.investigationId === context.investigationId, onClick: () => {
                            setInvestigationMenuAnchor(null);
                            if (investigation.investigationId !== context.investigationId) {
                                requestOpenInvestigation(investigation.investigationId);
                            }
                        }, children: investigation.investigationName?.trim() || investigation.recordingName }, investigation.investigationId)))] }), _jsx(OpenProjectDialog, { open: openOpen, onClose: () => setOpenOpen(false), onOpened: (project) => setActiveProject(project) }), _jsx(CreateProjectDialog, { open: createOpen, onClose: () => setCreateOpen(false), onCreated: (project) => setActiveProject(project) })] }));
}
