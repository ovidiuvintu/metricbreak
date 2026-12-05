import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton, List, ListItemButton, ListItemText, Stack, Tooltip, Typography, } from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import PlayArrowOutlinedIcon from "@mui/icons-material/PlayArrowOutlined";
import { investigationApi } from "./investigationApi";
function sortInvestigations(items) {
    return [...items].sort((a, b) => {
        const aKey = a.lastOpenedAtUtc ?? a.exportedAtUtc;
        const bKey = b.lastOpenedAtUtc ?? b.exportedAtUtc;
        return bKey.localeCompare(aKey);
    });
}
export function InvestigationsHomePanel({ onOpen, busy = false, limit, title = "Investigations", showDelete = false, projectId = "", onListChanged, }) {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [openingId, setOpeningId] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const response = projectId
                ? await investigationApi.listProjectInvestigations(projectId)
                : await investigationApi.listWorkspaceInvestigations();
            const sorted = sortInvestigations(response.investigations);
            setItems(limit ? sorted.slice(0, limit) : sorted);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to load investigations.");
        }
        finally {
            setLoading(false);
        }
    }, [limit, projectId]);
    useEffect(() => {
        void load();
    }, [load]);
    const handleOpen = async (investigationId) => {
        setOpeningId(investigationId);
        try {
            await onOpen(investigationId, projectId);
        }
        finally {
            setOpeningId(null);
        }
    };
    const handleDelete = async () => {
        if (!deleteTarget)
            return;
        setDeleting(true);
        try {
            if (projectId) {
                await investigationApi.deleteProjectInvestigation(deleteTarget.investigationId, projectId);
            }
            else {
                await investigationApi.deleteWorkspaceInvestigation(deleteTarget.investigationId);
            }
            setDeleteTarget(null);
            await load();
            onListChanged?.();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to delete investigation.");
        }
        finally {
            setDeleting(false);
        }
    };
    if (loading) {
        return (_jsx(Box, { sx: { display: "flex", justifyContent: "center", py: 2 }, children: _jsx(CircularProgress, { size: 24 }) }));
    }
    return (_jsxs(Stack, { spacing: 1, children: [_jsx(Typography, { variant: "subtitle2", children: title }), error && _jsx(Alert, { severity: "error", children: error }), items.length === 0 ? (_jsx(Typography, { variant: "caption", color: "text.secondary", children: "No saved investigations yet. Import a recording and use Save as investigation." })) : (_jsx(List, { disablePadding: true, dense: true, children: items.map((item) => (_jsxs(ListItemButton, { disabled: busy || openingId !== null || deleting, onClick: () => void handleOpen(item.investigationId), children: [_jsx(ListItemText, { primary: item.investigationName ?? item.recordingName, secondary: item.recordingName, slotProps: {
                                primary: { noWrap: true },
                                secondary: { noWrap: true },
                            } }), showDelete && (_jsx(Tooltip, { title: "Delete investigation", children: _jsx("span", { children: _jsx(IconButton, { size: "small", color: "error", disabled: busy || deleting, onClick: (event) => {
                                        event.stopPropagation();
                                        setDeleteTarget(item);
                                    }, children: _jsx(DeleteOutlineIcon, { fontSize: "small" }) }) }) })), _jsx(Button, { size: "small", startIcon: _jsx(PlayArrowOutlinedIcon, {}), disabled: busy || openingId === item.investigationId, onClick: (event) => {
                                event.stopPropagation();
                                void handleOpen(item.investigationId);
                            }, sx: { ml: 0.5 }, children: "Open" })] }, item.investigationId))) })), _jsxs(Dialog, { open: deleteTarget !== null, onClose: () => !deleting && setDeleteTarget(null), children: [_jsx(DialogTitle, { children: "Delete investigation?" }), _jsx(DialogContent, { children: _jsx(DialogContentText, { children: deleteTarget
                                ? projectId
                                    ? `Remove "${deleteTarget.investigationName ?? deleteTarget.recordingName}" from this project. This cannot be undone.`
                                    : `Remove "${deleteTarget.investigationName ?? deleteTarget.recordingName}" from the workspace store. This cannot be undone.`
                                : "" }) }), _jsxs(DialogActions, { children: [_jsx(Button, { disabled: deleting, onClick: () => setDeleteTarget(null), children: "Cancel" }), _jsx(Button, { color: "error", disabled: deleting, onClick: () => void handleDelete(), children: "Delete" })] })] })] }));
}
