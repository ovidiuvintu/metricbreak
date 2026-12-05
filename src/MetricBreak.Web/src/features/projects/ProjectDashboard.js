import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, Card, CardActions, CardContent, CircularProgress, Stack, Typography, } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import RefreshIcon from "@mui/icons-material/Refresh";
import { projectApi } from "./projectApi";
import { CreateProjectDialog } from "./CreateProjectDialog";
import { OpenProjectDialog } from "./OpenProjectDialog";
import { InvestigationsHomePanel } from "../investigations/InvestigationsHomePanel";
import { useWorkspace } from "../../workspace/WorkspaceProvider";
export function ProjectDashboard({ onOpenInvestigation, openInvestigationBusy = false, }) {
    const { activeProject, setActiveProject } = useWorkspace();
    const [projects, setProjects] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [openOpen, setOpenOpen] = useState(false);
    const [closingId, setClosingId] = useState(null);
    const refresh = useCallback(async () => {
        setError("");
        try {
            const result = await projectApi.getOpenProjects();
            setProjects(result);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to load projects.");
            throw err;
        }
        finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => {
        // Initial loading errors are shown in the dashboard.
        void refresh().catch(() => { });
    }, [refresh]);
    async function closeProject(projectId) {
        setClosingId(projectId);
        setError("");
        try {
            await projectApi.closeProject(projectId);
            if (activeProject?.projectId === projectId)
                setActiveProject(null);
            await refresh();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to close project.");
        }
        finally {
            setClosingId(null);
        }
    }
    return (_jsxs(Stack, { spacing: 3, children: [_jsxs(Box, { sx: {
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 2,
                }, children: [_jsxs(Box, { children: [_jsx(Typography, { variant: "h4", children: "Project Workspace" }), _jsx(Typography, { color: "text.secondary", children: "Manage recorded time-series investigations." })] }), _jsxs(Stack, { direction: "row", spacing: 1, children: [_jsx(Button, { startIcon: _jsx(RefreshIcon, {}), onClick: () => void refresh().catch(() => { }), children: "Refresh" }), _jsx(Button, { variant: "outlined", startIcon: _jsx(FolderOpenIcon, {}), onClick: () => setOpenOpen(true), children: "Open" }), _jsx(Button, { variant: "contained", startIcon: _jsx(AddIcon, {}), onClick: () => setCreateOpen(true), children: "New Project" })] })] }), error && _jsx(Alert, { severity: "error", children: error }), loading ? (_jsx(CircularProgress, {})) : projects.length === 0 ? (_jsx(Card, { variant: "outlined", children: _jsxs(CardContent, { sx: { py: 5, textAlign: "center" }, children: [_jsx(Typography, { variant: "h6", children: "No open projects" }), _jsx(Typography, { color: "text.secondary", children: "Create a new project or open an existing one." })] }) })) : (_jsx(Box, { sx: {
                    display: "grid",
                    gridTemplateColumns: {
                        xs: "1fr",
                        md: "repeat(2, minmax(0, 1fr))",
                    },
                    gap: 2,
                }, children: projects.map((project) => (_jsxs(Card, { variant: "outlined", children: [_jsxs(CardContent, { children: [_jsx(Typography, { variant: "h6", children: project.projectName }), _jsx(Typography, { variant: "body2", color: "text.secondary", sx: { overflowWrap: "anywhere", mt: 1 }, children: project.rootPath }), _jsxs(Typography, { sx: { mt: 2 }, children: ["Investigations: ", project.investigationCount] }), onOpenInvestigation && project.investigationCount > 0 && (_jsx(Box, { sx: { mt: 2 }, children: _jsx(InvestigationsHomePanel, { title: `Investigations in ${project.projectName}`, projectId: project.projectId, limit: 5, showDelete: true, busy: openInvestigationBusy, onOpen: onOpenInvestigation }) }))] }), _jsx(CardActions, { children: _jsx(Button, { color: "error", disabled: closingId !== null, onClick: () => void closeProject(project.projectId), children: closingId === project.projectId
                                    ? "Closing..."
                                    : "Close Project" }) })] }, project.projectId))) })), _jsx(CreateProjectDialog, { open: createOpen, onClose: () => setCreateOpen(false), onCreated: async (project) => {
                    setActiveProject(project);
                    await refresh();
                } }), _jsx(OpenProjectDialog, { open: openOpen, onClose: () => setOpenOpen(false), onOpened: async (project) => {
                    setActiveProject(project);
                    await refresh();
                } })] }));
}
