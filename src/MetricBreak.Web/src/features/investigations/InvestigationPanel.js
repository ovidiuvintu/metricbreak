import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Divider, FormControl, IconButton, InputLabel, ListItemButton, MenuItem, Select, Stack, TextField, Tooltip, Typography, } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";
import { projectApi } from "../projects/projectApi";
import { investigationApi } from "./investigationApi";
import { BookmarkEditorDialog } from "./BookmarkEditorDialog";
import { formatBookmarkTime } from "./formatBookmarkTime";
import { loadInvestigationSelection, saveInvestigationSelection, } from "./investigationSelectionStorage";
import { mergeVisibleBookmarks, suggestedInvestigationName } from "./investigationDraft";
import { useWorkspace } from "../../workspace/WorkspaceProvider";
export function InvestigationPanel({ sessionId, recordingName, currentSequence, currentTimestampNanoseconds, timestampOrigin, navigationBusy, setupHint, selectedChannelIds, onSeek, onBookmarksChanged, onRestoreUiState, resolveExportUiState, isUiStateDirty, isInvestigationDirty, onUiStateBaselineSaved, onOpenInvestigation, breakpointHit = null, pendingBookmarks, isolateDraft = false, notes, onNotesChange, onNotesBaseline, onCaptureBookmark, onEditBookmark, onDeleteBookmark, onPersistInvestigation, onDiscardUnsaved, linkedProjectId = null, }) {
    const { context, setActiveInvestigation } = useWorkspace();
    const appliedContextInvestigation = useRef(null);
    const [projects, setProjects] = useState([]);
    const [projectId, setProjectId] = useState("");
    const [investigationName, setInvestigationName] = useState("");
    const [investigationDescription, setInvestigationDescription] = useState("");
    const [investigations, setInvestigations] = useState([]);
    const [investigationId, setInvestigationId] = useState("");
    const [bookmarks, setBookmarks] = useState([]);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const [editingBookmark, setEditingBookmark] = useState(null);
    const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
    const [pendingInvestigationAction, setPendingInvestigationAction] = useState(null);
    const applyInvestigationSelection = async (nextId) => {
        setInvestigationId(nextId);
        if (!nextId)
            return;
        const summary = investigations.find((item) => item.investigationId === nextId);
        const displayName = summary?.investigationName ?? summary?.recordingName ?? "";
        setInvestigationName(displayName);
        setActiveInvestigation({
            investigationId: nextId,
            investigationName: displayName,
            projectId: projectId || null,
        });
        try {
            const document = await investigationApi.getInvestigation(nextId, projectId || null);
            if (document.uiState && onRestoreUiState) {
                onRestoreUiState({
                    selectedChannelIds: document.uiState.selectedChannelIds ?? [],
                    rightAxisChannelIds: document.uiState.rightAxisChannelIds ?? [],
                    axisPins: document.uiState.axisPins,
                    chartViewport: document.uiState.chartViewport ?? null,
                });
            }
            if (document.uiState && onUiStateBaselineSaved) {
                onUiStateBaselineSaved(nextId, {
                    selectedChannelIds: document.uiState.selectedChannelIds ?? [],
                    rightAxisChannelIds: document.uiState.rightAxisChannelIds ?? [],
                    axisPins: document.uiState.axisPins,
                    chartViewport: document.uiState.chartViewport ?? null,
                });
            }
            const description = document.metadata?.description?.trim() ?? "";
            setInvestigationDescription(description);
            onNotesBaseline?.(description);
        }
        catch {
            // Selection still works when detail load fails.
        }
    };
    const requestInvestigationSwitch = (action) => {
        if ((isInvestigationDirty ?? isUiStateDirty)?.()) {
            setPendingInvestigationAction(action);
            setDiscardDialogOpen(true);
            return;
        }
        if (action.type === "select") {
            void applyInvestigationSelection(action.investigationId);
            return;
        }
        if (onOpenInvestigation && investigationId) {
            void onOpenInvestigation(investigationId, projectId);
        }
    };
    const loadProjects = useCallback(async () => {
        try {
            const openProjects = await projectApi.getOpenProjects();
            setProjects(openProjects);
            if (openProjects.length === 0) {
                if (projectId !== "") {
                    setProjectId("");
                }
                return;
            }
            const projectIsOpen = openProjects.some((project) => project.projectId === projectId);
            if (projectId !== "" && !projectIsOpen) {
                setProjectId("");
                setInvestigationId("");
            }
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to load projects.");
        }
    }, [projectId]);
    const loadInvestigations = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const response = projectId
                ? await investigationApi.listProjectInvestigations(projectId)
                : await investigationApi.listWorkspaceInvestigations(recordingName);
            const items = projectId && recordingName
                ? response.investigations.filter((item) => item.recordingName === recordingName)
                : response.investigations;
            setInvestigations(items);
            if (isolateDraft) {
                setInvestigationId("");
            }
            else if (items.length === 1) {
                setInvestigationId(items[0].investigationId);
            }
            else if (!items.some((item) => item.investigationId === investigationId)) {
                setInvestigationId("");
            }
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to load investigations.");
        }
        finally {
            setLoading(false);
        }
    }, [projectId, recordingName, investigationId, isolateDraft]);
    const loadBookmarks = useCallback(async () => {
        if (!investigationId) {
            setBookmarks([]);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const response = await investigationApi.listBookmarks(investigationId, projectId || null);
            setBookmarks(response.bookmarks);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to load bookmarks.");
        }
        finally {
            setLoading(false);
        }
    }, [investigationId, projectId]);
    useEffect(() => {
        void loadProjects();
    }, [loadProjects]);
    const nameSuggestionRef = useRef(null);
    useEffect(() => {
        if (context.investigationId || investigationId)
            return;
        const suggested = suggestedInvestigationName(recordingName);
        if (!suggested || nameSuggestionRef.current === suggested)
            return;
        nameSuggestionRef.current = suggested;
        setInvestigationName((current) => current.trim() ? current : suggested);
    }, [recordingName, context.investigationId, investigationId]);
    useEffect(() => {
        if (!context.investigationId)
            return;
        if (appliedContextInvestigation.current === context.investigationId)
            return;
        appliedContextInvestigation.current = context.investigationId;
        setInvestigationId(context.investigationId);
        if (context.investigationName)
            setInvestigationName(context.investigationName);
        setProjectId(linkedProjectId ?? "");
    }, [context.investigationId, context.investigationName, linkedProjectId]);
    useEffect(() => {
        if (!recordingName || isolateDraft)
            return;
        const saved = loadInvestigationSelection(recordingName);
        if (saved) {
            setProjectId(saved.projectId);
            setInvestigationId(saved.investigationId);
        }
    }, [recordingName, isolateDraft]);
    useEffect(() => {
        void loadInvestigations();
    }, [loadInvestigations]);
    useEffect(() => {
        void loadBookmarks();
    }, [loadBookmarks]);
    useEffect(() => {
        if (!recordingName || !investigationId)
            return;
        saveInvestigationSelection({
            recordingName,
            projectId,
            investigationId,
        });
    }, [recordingName, projectId, investigationId]);
    const descriptionValue = notes !== undefined ? notes : investigationDescription;
    const handleExport = async () => {
        if (!sessionId)
            return false;
        const name = investigationName.trim();
        if (!name) {
            setError("Enter an investigation name.");
            return false;
        }
        setBusy(true);
        setError(null);
        try {
            const description = descriptionValue.trim() || null;
            if (onPersistInvestigation) {
                await onPersistInvestigation({
                    name,
                    description,
                    projectId: projectId || null,
                    investigationId: isolateDraft ? null : (investigationId || null),
                });
                setInvestigationName(name);
                setInvestigationDescription(description ?? "");
                return true;
            }
            const uiState = resolveExportUiState?.() ?? {
                selectedChannelIds,
                rightAxisChannelIds: [],
            };
            const response = await investigationApi.exportSession(sessionId, {
                investigationId: investigationId || null,
                name,
                description,
                projectId: projectId || null,
                uiState,
                breakpointHit,
            });
            setInvestigationId(response.investigationId);
            setInvestigationName(name);
            setActiveInvestigation({
                investigationId: response.investigationId,
                investigationName: name,
                projectId: projectId || null,
            });
            await loadInvestigations();
            await loadBookmarks();
            onBookmarksChanged?.();
            onUiStateBaselineSaved?.(response.investigationId, uiState);
            return true;
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to export investigation.");
            return false;
        }
        finally {
            setBusy(false);
        }
    };
    const handleSelectInvestigation = (nextId) => {
        if (!nextId) {
            setInvestigationId("");
            return;
        }
        requestInvestigationSwitch({ type: "select", investigationId: nextId });
    };
    const handleQuickBookmarkHere = () => {
        if (currentSequence == null || currentTimestampNanoseconds == null)
            return;
        if (!onCaptureBookmark) {
            setError("Bookmarking is unavailable until a recording is open.");
            return;
        }
        setError(null);
        onCaptureBookmark({
            sampleSequence: currentSequence,
            timestampNanoseconds: currentTimestampNanoseconds,
        });
        onBookmarksChanged?.();
    };
    const handleCreateBookmark = async (title, annotation) => {
        if (currentSequence == null || currentTimestampNanoseconds == null)
            return;
        if (onCaptureBookmark) {
            setError(null);
            onCaptureBookmark({
                sampleSequence: currentSequence,
                timestampNanoseconds: currentTimestampNanoseconds,
                title: title || null,
                annotation: annotation || null,
            });
            setEditorOpen(false);
            onBookmarksChanged?.();
            return;
        }
        if (!investigationId)
            return;
        setBusy(true);
        setError(null);
        try {
            await investigationApi.createBookmark(investigationId, {
                sampleSequence: currentSequence,
                timestampNanoseconds: currentTimestampNanoseconds,
                title: title || null,
                annotation: annotation || null,
            }, projectId || null);
            setEditorOpen(false);
            await loadBookmarks();
            onBookmarksChanged?.();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to add bookmark.");
        }
        finally {
            setBusy(false);
        }
    };
    const handleUpdateBookmark = async (title, annotation) => {
        if (!editingBookmark)
            return;
        if (onEditBookmark) {
            setError(null);
            onEditBookmark(editingBookmark.bookmarkId, title || null, annotation || null);
            setEditorOpen(false);
            setEditingBookmark(null);
            onBookmarksChanged?.();
            return;
        }
        if (!investigationId)
            return;
        setBusy(true);
        setError(null);
        try {
            await investigationApi.updateBookmark(investigationId, editingBookmark.bookmarkId, { title: title || null, annotation: annotation || null }, projectId || null);
            setEditorOpen(false);
            setEditingBookmark(null);
            await loadBookmarks();
            onBookmarksChanged?.();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to update bookmark.");
        }
        finally {
            setBusy(false);
        }
    };
    const handleDeleteBookmark = async (bookmarkId) => {
        if (onDeleteBookmark) {
            setError(null);
            onDeleteBookmark(bookmarkId);
            onBookmarksChanged?.();
            return;
        }
        if (!investigationId)
            return;
        setBusy(true);
        setError(null);
        try {
            await investigationApi.deleteBookmark(investigationId, bookmarkId, projectId || null);
            await loadBookmarks();
            onBookmarksChanged?.();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to delete bookmark.");
        }
        finally {
            setBusy(false);
        }
    };
    const canQuickBookmark = Boolean(onCaptureBookmark) &&
        currentSequence != null &&
        currentTimestampNanoseconds != null;
    const canBookmark = Boolean(onCaptureBookmark || investigationId) &&
        currentSequence != null &&
        currentTimestampNanoseconds != null;
    const visibleBookmarks = useMemo(() => pendingBookmarks
        ? mergeVisibleBookmarks(bookmarks, pendingBookmarks)
        : bookmarks, [bookmarks, pendingBookmarks]);
    return (_jsxs(Stack, { spacing: 1, sx: { width: "100%", minWidth: 0, p: 1 }, children: [_jsx(Typography, { variant: "subtitle2", children: "Investigation" }), _jsx(Alert, { severity: "info", sx: { py: 0.25, "& .MuiAlert-message": { fontSize: "0.75rem" } }, children: "Bookmark samples from the chart or a breakpoint hit. They stay in an unsaved draft until you save the investigation. Project is optional." }), setupHint && (_jsx(Alert, { severity: "warning", sx: { py: 0.25 }, children: setupHint })), error && _jsx(Alert, { severity: "error", children: error }), _jsxs(FormControl, { size: "small", fullWidth: true, children: [_jsx(InputLabel, { id: "investigation-project-label", children: "Project" }), _jsxs(Select, { labelId: "investigation-project-label", label: "Project", displayEmpty: true, value: projectId, onChange: (event) => {
                            setProjectId(event.target.value);
                            setInvestigationId("");
                        }, children: [_jsx(MenuItem, { value: "", children: "No project" }), projects.map((project) => (_jsx(MenuItem, { value: project.projectId, children: project.projectName }, project.projectId)))] })] }), projects.length === 0 && (_jsx(Typography, { variant: "caption", color: "text.secondary", children: "Investigations can be saved without a project. Use Projects \u2192 New Project to create or open a project folder when you want investigations filed on disk." })), _jsx(TextField, { size: "small", label: "Investigation name", value: investigationName, onChange: (event) => setInvestigationName(event.target.value), placeholder: recordingName ?? "Investigation name", fullWidth: true }), _jsx(TextField, { size: "small", label: "Description / notes", value: descriptionValue, onChange: (event) => {
                    const value = event.target.value;
                    if (notes === undefined)
                        setInvestigationDescription(value);
                    onNotesChange?.(value);
                }, placeholder: "Optional summary of what you are investigating", fullWidth: true, multiline: true, minRows: 2 }), _jsxs(Stack, { direction: "row", spacing: 1, useFlexGap: true, sx: { flexWrap: "wrap" }, children: [_jsx(Button, { size: "small", variant: "outlined", startIcon: _jsx(SaveOutlinedIcon, {}), disabled: !sessionId || busy, onClick: () => void handleExport(), children: investigationId ? "Save investigation" : "Save as investigation" }), _jsx(Button, { size: "small", variant: "contained", disabled: !investigationId || busy || navigationBusy || !onOpenInvestigation, onClick: () => {
                            if (!investigationId || !onOpenInvestigation)
                                return;
                            requestInvestigationSwitch({ type: "open" });
                        }, children: "Open investigation" })] }), _jsxs(FormControl, { size: "small", fullWidth: true, children: [_jsx(InputLabel, { id: "investigation-select-label", children: "Investigation" }), _jsx(Select, { labelId: "investigation-select-label", label: "Investigation", value: investigations.some((item) => item.investigationId === investigationId)
                            ? investigationId
                            : "", onChange: (event) => void handleSelectInvestigation(event.target.value), displayEmpty: true, renderValue: (value) => {
                            if (!value) {
                                return investigations.length === 0
                                    ? "None yet for this recording"
                                    : "Select investigation";
                            }
                            const selected = investigations.find((item) => item.investigationId === value);
                            return selected?.investigationName ??
                                selected?.recordingName ??
                                value;
                        }, children: investigations.map((item) => (_jsxs(MenuItem, { value: item.investigationId, children: [item.investigationName ?? item.recordingName, !projectId ? " (no project)" : ""] }, item.investigationId))) })] }), recordingName && investigations.length === 0 && !loading && (_jsxs(Typography, { variant: "caption", color: "text.secondary", children: ["No saved investigation for", " ", _jsx("strong", { children: recordingName }), ". Load the recording on Recordings and click", " ", _jsx("strong", { children: "Save as investigation" }), "."] })), _jsxs(Box, { sx: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }, children: [_jsxs(Typography, { variant: "subtitle2", children: ["Bookmarks (", visibleBookmarks.length, ")"] }), _jsxs(Stack, { direction: "row", spacing: 0.5, children: [_jsx(Button, { size: "small", variant: "outlined", disabled: !canQuickBookmark || busy || navigationBusy, onClick: () => void handleQuickBookmarkHere(), children: "Quick bookmark" }), _jsx(Button, { size: "small", startIcon: _jsx(AddIcon, {}), disabled: !canBookmark || busy || navigationBusy, onClick: () => {
                                    setEditingBookmark(null);
                                    setEditorOpen(true);
                                }, children: "Add with note\u2026" })] })] }), loading ? (_jsx(Box, { sx: { display: "flex", justifyContent: "center", py: 3 }, children: _jsx(CircularProgress, { size: 24 }) })) : visibleBookmarks.length === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { py: 1 }, children: investigationId
                    ? "No bookmarks yet. Pause at an interesting sample and add one."
                    : "Bookmarks stay in this draft until you save the investigation." })) : (_jsx(Stack, { divider: _jsx(Divider, { flexItem: true }), spacing: 0, children: visibleBookmarks.map((bookmark) => {
                    const label = bookmark.title?.trim() ||
                        `Sample ${bookmark.sampleSequence.toLocaleString()}`;
                    return (_jsxs(Box, { sx: { display: "flex", alignItems: "flex-start", gap: 0.5 }, children: [_jsxs(ListItemButton, { dense: true, disabled: navigationBusy || busy, onClick: () => onSeek(bookmark.sampleSequence), sx: { flex: 1, alignItems: "flex-start", flexDirection: "column" }, children: [_jsx(Typography, { variant: "body2", sx: { fontWeight: 600 }, children: label }), _jsxs(Typography, { variant: "caption", color: "text.secondary", children: ["#", bookmark.sampleSequence.toLocaleString(), " \u00B7", " ", formatBookmarkTime(bookmark.timestampNanoseconds, timestampOrigin)] }), bookmark.annotation && (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { mt: 0.5 }, children: bookmark.annotation }))] }), _jsxs(Stack, { direction: "row", sx: { pt: 0.5, flexShrink: 0 }, children: [_jsx(Tooltip, { title: "Edit bookmark", children: _jsx("span", { children: _jsx(IconButton, { size: "small", disabled: busy || navigationBusy, onClick: () => {
                                                    setEditingBookmark(bookmark);
                                                    setEditorOpen(true);
                                                }, children: _jsx(EditOutlinedIcon, { fontSize: "small" }) }) }) }), _jsx(Tooltip, { title: "Delete bookmark", children: _jsx("span", { children: _jsx(IconButton, { size: "small", color: "error", disabled: busy || navigationBusy, onClick: () => void handleDeleteBookmark(bookmark.bookmarkId), children: _jsx(DeleteOutlineIcon, { fontSize: "small" }) }) }) })] })] }, bookmark.bookmarkId));
                }) })), _jsxs(Dialog, { open: discardDialogOpen, onClose: () => {
                    setDiscardDialogOpen(false);
                    setPendingInvestigationAction(null);
                }, children: [_jsx(DialogTitle, { children: "Save investigation before switching?" }), _jsx(DialogContent, { children: _jsx(DialogContentText, { children: "Bookmarks, notes, breakpoints, or chart layout have not been saved. Save, discard, or stay here." }) }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: () => {
                                    setDiscardDialogOpen(false);
                                    setPendingInvestigationAction(null);
                                }, children: "Cancel" }), _jsx(Button, { onClick: () => {
                                    void (async () => {
                                        const saved = await handleExport();
                                        if (!saved)
                                            return;
                                        const pending = pendingInvestigationAction;
                                        setDiscardDialogOpen(false);
                                        setPendingInvestigationAction(null);
                                        if (!pending)
                                            return;
                                        if (pending.type === "select") {
                                            void applyInvestigationSelection(pending.investigationId);
                                        }
                                        else if (onOpenInvestigation && investigationId) {
                                            void onOpenInvestigation(investigationId, projectId);
                                        }
                                    })();
                                }, children: "Save and continue" }), _jsx(Button, { color: "warning", onClick: () => {
                                    const pending = pendingInvestigationAction;
                                    setDiscardDialogOpen(false);
                                    setPendingInvestigationAction(null);
                                    onDiscardUnsaved?.();
                                    if (!pending)
                                        return;
                                    if (pending.type === "select") {
                                        void applyInvestigationSelection(pending.investigationId);
                                    }
                                    else if (onOpenInvestigation && investigationId) {
                                        void onOpenInvestigation(investigationId, projectId);
                                    }
                                }, children: "Discard and continue" })] })] }), _jsx(BookmarkEditorDialog, { open: editorOpen, title: editingBookmark ? "Edit bookmark" : "Add bookmark", initialTitle: editingBookmark?.title ?? "", initialAnnotation: editingBookmark?.annotation ?? "", busy: busy, onClose: () => {
                    if (busy)
                        return;
                    setEditorOpen(false);
                    setEditingBookmark(null);
                }, onSave: (title, annotation) => {
                    if (editingBookmark) {
                        void handleUpdateBookmark(title, annotation);
                    }
                    else {
                        void handleCreateBookmark(title, annotation);
                    }
                } })] }));
}
