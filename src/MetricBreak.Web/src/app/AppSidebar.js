import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText, ListSubheader, Tooltip, Typography, useMediaQuery, useTheme, } from "@mui/material";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import FactCheckOutlinedIcon from "@mui/icons-material/FactCheckOutlined";
import StorageOutlinedIcon from "@mui/icons-material/StorageOutlined";
import ManageSearchOutlinedIcon from "@mui/icons-material/ManageSearchOutlined";
import AnalyticsOutlinedIcon from "@mui/icons-material/AnalyticsOutlined";
import FolderOpenOutlinedIcon from "@mui/icons-material/FolderOpenOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { CreateProjectDialog } from "../features/projects/CreateProjectDialog";
import { OpenProjectDialog } from "../features/projects/OpenProjectDialog";
const projectNavigation = [
    { id: "recordings", label: "Recordings", icon: StorageOutlinedIcon },
    { id: "triage", label: "Triage", icon: FactCheckOutlinedIcon },
    { id: "investigations", label: "Investigations", icon: ManageSearchOutlinedIcon },
    { id: "analysis", label: "Analysis", icon: AnalyticsOutlinedIcon },
];
const generalNavigation = [
    { id: "dashboard", label: "Dashboard", icon: DashboardOutlinedIcon },
    { id: "projects", label: "Projects", icon: FolderOpenOutlinedIcon },
    { id: "settings", label: "Settings", icon: SettingsOutlinedIcon },
];
export function AppSidebar({ selected, onSelect, mobileOpen, onMobileClose, }) {
    const theme = useTheme();
    const mobile = useMediaQuery(theme.breakpoints.down("md"));
    const [collapsed, setCollapsed] = useState(false);
    const [promptOpen, setPromptOpen] = useState(false);
    const [createOpen, setCreateOpen] = useState(false);
    const [openOpen, setOpenOpen] = useState(false);
    const { activeProject, setActiveProject } = useWorkspace();
    const showLabels = !collapsed || mobile;
    const workspaceLabel = activeProject?.projectName ?? "Quick session";
    const width = collapsed ? 72 : 240;
    const content = (_jsxs(Box, { sx: {
            width: mobile ? 240 : width,
            height: "100%",
            display: "flex",
            flexDirection: "column",
            bgcolor: "background.paper",
            transition: theme.transitions.create("width"),
        }, children: [!mobile && (_jsx(Box, { sx: { display: "flex", justifyContent: "flex-end", p: 1 }, children: _jsx(Tooltip, { title: collapsed ? "Expand sidebar" : "Collapse sidebar", children: _jsx(IconButton, { onClick: () => setCollapsed((value) => !value), size: "small", "aria-label": collapsed ? "Expand sidebar" : "Collapse sidebar", children: collapsed ? _jsx(ChevronRightIcon, {}) : _jsx(ChevronLeftIcon, {}) }) }) })), _jsx(Divider, {}), _jsx(List, { sx: { px: 1, py: 1 }, children: generalNavigation.map(({ id, label, icon: Icon }) => (_jsx(Tooltip, { title: showLabels ? "" : label, placement: "right", children: _jsxs(ListItemButton, { selected: selected === id, onClick: () => {
                            onSelect(id);
                            if (mobile)
                                onMobileClose();
                        }, sx: {
                            minHeight: 44,
                            borderRadius: 1,
                            justifyContent: showLabels ? "flex-start" : "center",
                            px: 1.5,
                            mb: 0.5,
                            "&.Mui-selected": {
                                bgcolor: "primary.main",
                                color: "primary.contrastText",
                                "&:hover": { bgcolor: "primary.main" },
                                "& .MuiListItemIcon-root": { color: "inherit" },
                            },
                        }, children: [_jsx(ListItemIcon, { sx: { minWidth: showLabels ? 38 : 0, color: "inherit" }, children: _jsx(Icon, { fontSize: "small" }) }), showLabels && (_jsx(ListItemText, { primary: label, slotProps: { primary: { sx: { fontSize: 14, fontWeight: selected === id ? 600 : 400 } } } }))] }) }, id))) }), _jsx(Divider, {}), _jsxs(List, { sx: { px: 1, py: 1 }, subheader: showLabels ? (_jsx(ListSubheader, { disableSticky: true, sx: { bgcolor: "transparent", lineHeight: "32px", px: 1.5 }, children: workspaceLabel })) : undefined, children: [!activeProject && (_jsx(Tooltip, { title: showLabels ? "" : "Open a project or use quick CSV analysis", placement: "right", children: _jsxs(ListItemButton, { onClick: () => setPromptOpen(true), sx: { minHeight: 44, borderRadius: 1, justifyContent: showLabels ? "flex-start" : "center", px: 1.5, mb: 0.5 }, children: [_jsx(ListItemIcon, { sx: { minWidth: showLabels ? 38 : 0 }, children: _jsx(FolderOpenOutlinedIcon, { fontSize: "small" }) }), showLabels && (_jsx(ListItemText, { primary: "Select a project", secondary: "Optional for quick CSV analysis", slotProps: { primary: { sx: { fontSize: 14 } }, secondary: { sx: { fontSize: 12 } } } }))] }) })), projectNavigation.map(({ id, label, icon: Icon }) => (_jsx(Tooltip, { title: showLabels ? "" : label, placement: "right", children: _jsxs(ListItemButton, { selected: selected === id, onClick: () => {
                                onSelect(id);
                                if (mobile)
                                    onMobileClose();
                            }, sx: {
                                minHeight: 44,
                                borderRadius: 1,
                                justifyContent: showLabels ? "flex-start" : "center",
                                px: 1.5,
                                mb: 0.5,
                                "&.Mui-selected": {
                                    bgcolor: "primary.main",
                                    color: "primary.contrastText",
                                    "&:hover": { bgcolor: "primary.main" },
                                    "& .MuiListItemIcon-root": { color: "inherit" },
                                },
                            }, children: [_jsx(ListItemIcon, { sx: { minWidth: showLabels ? 38 : 0, color: "inherit" }, children: _jsx(Icon, { fontSize: "small" }) }), showLabels && (_jsx(ListItemText, { primary: label, slotProps: { primary: { sx: { fontSize: 14, fontWeight: selected === id ? 600 : 400 } } } }))] }) }, id)))] }), _jsxs(Dialog, { open: promptOpen, onClose: () => setPromptOpen(false), fullWidth: true, maxWidth: "xs", children: [_jsx(DialogTitle, { children: "Select a project" }), _jsx(DialogContent, { children: _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Quick CSV analysis works without a project. Create or open a project when you want to save and organize ongoing work." }) }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: () => setPromptOpen(false), children: "Cancel" }), _jsx(Button, { onClick: () => { setPromptOpen(false); setOpenOpen(true); }, children: "Open" }), _jsx(Button, { variant: "contained", onClick: () => { setPromptOpen(false); setCreateOpen(true); }, children: "New project" })] })] }), _jsx(OpenProjectDialog, { open: openOpen, onClose: () => setOpenOpen(false), onOpened: (project) => setActiveProject(project) }), _jsx(CreateProjectDialog, { open: createOpen, onClose: () => setCreateOpen(false), onCreated: (project) => setActiveProject(project) })] }));
    if (mobile) {
        return (_jsx(Drawer, { variant: "temporary", open: mobileOpen, onClose: onMobileClose, ModalProps: { keepMounted: true }, children: content }));
    }
    return (_jsx(Box, { component: "aside", sx: {
            width,
            flexShrink: 0,
            borderRight: 1,
            borderColor: "divider",
            transition: theme.transitions.create("width"),
        }, children: content }));
}
