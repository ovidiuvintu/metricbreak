import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Divider,
    FormControl,
    IconButton,
    InputLabel,
    ListItemButton,
    MenuItem,
    Select,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";

import { projectApi } from "../projects/projectApi";
import type { ProjectSummary } from "../projects/projectTypes";
import { investigationApi } from "./investigationApi";
import type {
    BookmarkChartState,
    InvestigationBookmark,
    InvestigationHit,
    InvestigationSummary,
    InvestigationUiState,
} from "./investigationTypes";
import { BookmarkEditorDialog } from "./BookmarkEditorDialog";
import { formatBookmarkTime } from "./formatBookmarkTime";
import {
    loadInvestigationSelection,
    saveInvestigationSelection,
} from "./investigationSelectionStorage";
import type { PendingBookmarkChanges } from "./investigationDraft";
import {
    hasPendingBookmarkChanges,
    isDraftBookmarkId,
    mergeVisibleBookmarks,
    suggestedInvestigationName,
} from "./investigationDraft";
import { useWorkspace } from "../../workspace/WorkspaceProvider";
import { BookmarkSpanChart, type BookmarkChartChannel } from "./BookmarkSpanChart";
import { bookmarkChartRightNames } from "./bookmarkChartState";

interface InvestigationPanelProps {
    sessionId: string | null;
    recordingName: string | null;
    currentSequence: number | null;
    currentTimestampNanoseconds: number | null;
    timestampOrigin: "Unix" | "Elapsed";
    navigationBusy: boolean;
    setupHint?: string | null;
    selectedChannelIds: string[];
    sampleCount?: number;
    sessionRecordingId?: string | null;
    chartChannels?: BookmarkChartChannel[];
    onSeek: (sequence: number) => void;
    onBookmarksChanged?: () => void;
    onRestoreUiState?: (uiState: InvestigationUiState) => void;
    resolveExportUiState?: () => InvestigationUiState;
    isUiStateDirty?: () => boolean;
    isInvestigationDirty?: () => boolean;
    onUiStateBaselineSaved?: (
        investigationId: string,
        uiState: InvestigationUiState,
    ) => void;
    onOpenInvestigation?: (
        investigationId: string,
        projectId: string,
    ) => Promise<void>;
    breakpointHit?: InvestigationHit | null;
    pendingBookmarks?: PendingBookmarkChanges;
    isolateDraft?: boolean;
    notes?: string;
    onNotesChange?: (value: string) => void;
    onNotesBaseline?: (value: string) => void;
    onCaptureBookmark?: (payload: {
        sampleSequence: number;
        timestampNanoseconds: number;
        title?: string | null;
        annotation?: string | null;
    }) => void;
    onEditBookmark?: (
        bookmarkId: string,
        title: string | null,
        annotation: string | null,
    ) => void;
    onDeleteBookmark?: (bookmarkId: string) => void;
    onPersistInvestigation?: (input: {
        name: string;
        description: string | null;
        projectId: string | null;
        investigationId: string | null;
    }) => Promise<void>;
    onDiscardUnsaved?: () => void;
    linkedProjectId?: string | null;
}

export function InvestigationPanel({
    sessionId,
    recordingName,
    currentSequence,
    currentTimestampNanoseconds,
    timestampOrigin,
    navigationBusy,
    setupHint,
    selectedChannelIds,
    sampleCount = 0,
    sessionRecordingId = null,
    chartChannels = [],
    onSeek,
    onBookmarksChanged,
    onRestoreUiState,
    resolveExportUiState,
    isUiStateDirty,
    isInvestigationDirty,
    onUiStateBaselineSaved,
    onOpenInvestigation,
    breakpointHit = null,
    pendingBookmarks,
    isolateDraft = false,
    notes,
    onNotesChange,
    onNotesBaseline,
    onCaptureBookmark,
    onEditBookmark,
    onDeleteBookmark,
    onPersistInvestigation,
    onDiscardUnsaved,
    linkedProjectId = null,
}: InvestigationPanelProps) {
    const { context, setActiveInvestigation } = useWorkspace();
    const appliedContextInvestigation = useRef<string | null>(null);
    const [projects, setProjects] = useState<ProjectSummary[]>([]);
    const [projectId, setProjectId] = useState("");
    const [investigationName, setInvestigationName] = useState("");
    const [investigationDescription, setInvestigationDescription] = useState("");
    const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
    const [investigationId, setInvestigationId] = useState("");
    const [bookmarks, setBookmarks] = useState<InvestigationBookmark[]>([]);
    const [savedChart, setSavedChart] = useState<{
        recordingId: string;
        sampleCount: number;
        channelNames: string[];
        rightAxisNames: string[];
    } | null>(null);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const [editingBookmark, setEditingBookmark] = useState<InvestigationBookmark | null>(null);
    const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
    const [pendingInvestigationAction, setPendingInvestigationAction] = useState<
        | { type: "select"; investigationId: string }
        | { type: "open" }
        | null
    >(null);

    const applyInvestigationSelection = async (nextId: string) => {
        setInvestigationId(nextId);
        if (!nextId) return;

        const summary = investigations.find((item) => item.investigationId === nextId);
        const displayName = summary?.investigationName ?? summary?.recordingName ?? "";
        setInvestigationName(displayName);

        setActiveInvestigation({
            investigationId: nextId,
            investigationName: displayName,
            projectId: projectId || null,
        });

        try {
            const document = await investigationApi.getInvestigation(
                nextId,
                projectId || null,
            );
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
        } catch {
            // Selection still works when detail load fails.
        }
    };

    const requestInvestigationSwitch = (
        action:
            | { type: "select"; investigationId: string }
            | { type: "open" },
    ) => {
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

            const projectIsOpen = openProjects.some(
                (project) => project.projectId === projectId,
            );

            if (projectId !== "" && !projectIsOpen) {
                setProjectId("");
                setInvestigationId("");
            }
        } catch (err) {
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
                ? response.investigations.filter(
                    (item) => item.recordingName === recordingName,
                )
                : response.investigations;

            setInvestigations(items);

            if (isolateDraft) {
                setInvestigationId("");
            } else if (items.length === 1) {
                setInvestigationId(items[0].investigationId);
            } else if (!items.some((item) => item.investigationId === investigationId)) {
                setInvestigationId("");
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to load investigations.");
        } finally {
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
            const response = await investigationApi.listBookmarks(
                investigationId,
                projectId || null,
            );
            setBookmarks(response.bookmarks);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to load bookmarks.");
        } finally {
            setLoading(false);
        }
    }, [investigationId, projectId]);

    useEffect(() => {
        void loadProjects();
    }, [loadProjects]);

    const nameSuggestionRef = useRef<string | null>(null);
    useEffect(() => {
        if (context.investigationId || investigationId) return;
        const suggested = suggestedInvestigationName(recordingName);
        if (!suggested || nameSuggestionRef.current === suggested) return;
        nameSuggestionRef.current = suggested;
        setInvestigationName((current) => current.trim() ? current : suggested);
    }, [recordingName, context.investigationId, investigationId]);

    useEffect(() => {
        if (!context.investigationId) return;
        if (appliedContextInvestigation.current === context.investigationId) return;
        appliedContextInvestigation.current = context.investigationId;
        setInvestigationId(context.investigationId);
        if (context.investigationName) setInvestigationName(context.investigationName);
        setProjectId(linkedProjectId ?? "");
    }, [context.investigationId, context.investigationName, linkedProjectId]);

    useEffect(() => {
        if (!recordingName || isolateDraft) return;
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
        if (!investigationId || isolateDraft) {
            setSavedChart(null);
            return;
        }

        let cancelled = false;
        void investigationApi.getInvestigation(investigationId, projectId || null)
            .then((document) => {
                if (cancelled) return;
                const recordingId = document.recording?.recordingId ?? "";
                if (!recordingId || recordingId === "00000000-0000-0000-0000-000000000000") {
                    setSavedChart(null);
                    return;
                }
                setSavedChart({
                    recordingId,
                    sampleCount: document.recording?.sampleCount ?? 0,
                    channelNames: document.uiState?.selectedChannelNames?.filter(Boolean) ?? [],
                    rightAxisNames: document.uiState?.rightAxisChannelNames?.filter(Boolean) ?? [],
                });
            })
            .catch(() => {
                if (!cancelled) setSavedChart(null);
            });
        return () => {
            cancelled = true;
        };
    }, [investigationId, projectId, isolateDraft]);

    useEffect(() => {
        if (!recordingName || !investigationId) return;
        saveInvestigationSelection({
            recordingName,
            projectId,
            investigationId,
        });
    }, [recordingName, projectId, investigationId]);

    const descriptionValue = notes !== undefined ? notes : investigationDescription;

    const handleExport = async (): Promise<boolean> => {
        if (!sessionId) return false;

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
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to export investigation.");
            return false;
        } finally {
            setBusy(false);
        }
    };

    const handleSelectInvestigation = (nextId: string) => {
        if (!nextId) {
            setInvestigationId("");
            return;
        }
        requestInvestigationSwitch({ type: "select", investigationId: nextId });
    };

    const handleQuickBookmarkHere = () => {
        if (currentSequence == null || currentTimestampNanoseconds == null) return;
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

    const handleCreateBookmark = async (title: string, annotation: string) => {
        if (currentSequence == null || currentTimestampNanoseconds == null) return;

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

        if (!investigationId) return;

        setBusy(true);
        setError(null);

        try {
            await investigationApi.createBookmark(
                investigationId,
                {
                    sampleSequence: currentSequence,
                    timestampNanoseconds: currentTimestampNanoseconds,
                    title: title || null,
                    annotation: annotation || null,
                },
                projectId || null,
            );
            setEditorOpen(false);
            await loadBookmarks();
            onBookmarksChanged?.();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to add bookmark.");
        } finally {
            setBusy(false);
        }
    };

    const handleUpdateBookmark = async (title: string, annotation: string) => {
        if (!editingBookmark) return;

        if (onEditBookmark) {
            setError(null);
            onEditBookmark(editingBookmark.bookmarkId, title || null, annotation || null);
            setEditorOpen(false);
            setEditingBookmark(null);
            onBookmarksChanged?.();
            return;
        }

        if (!investigationId) return;

        setBusy(true);
        setError(null);

        try {
            await investigationApi.updateBookmark(
                investigationId,
                editingBookmark.bookmarkId,
                { title: title || null, annotation: annotation || null },
                projectId || null,
            );
            setEditorOpen(false);
            setEditingBookmark(null);
            await loadBookmarks();
            onBookmarksChanged?.();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to update bookmark.");
        } finally {
            setBusy(false);
        }
    };

    const handleDeleteBookmark = async (bookmarkId: string) => {
        if (onDeleteBookmark) {
            setError(null);
            onDeleteBookmark(bookmarkId);
            onBookmarksChanged?.();
            return;
        }

        if (!investigationId) return;

        setBusy(true);
        setError(null);

        try {
            await investigationApi.deleteBookmark(
                investigationId,
                bookmarkId,
                projectId || null,
            );
            await loadBookmarks();
            onBookmarksChanged?.();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to delete bookmark.");
        } finally {
            setBusy(false);
        }
    };

    const canQuickBookmark = Boolean(onCaptureBookmark) &&
        currentSequence != null &&
        currentTimestampNanoseconds != null;

    const canBookmark = Boolean(onCaptureBookmark || investigationId) &&
        currentSequence != null &&
        currentTimestampNanoseconds != null;

    const visibleBookmarks = useMemo(
        () => pendingBookmarks
            ? mergeVisibleBookmarks(bookmarks, pendingBookmarks)
            : bookmarks,
        [bookmarks, pendingBookmarks],
    );

    const bookmarksAreUnsaved = Boolean(
        pendingBookmarks && hasPendingBookmarkChanges(pendingBookmarks),
    );
    const hasSavedBookmark = visibleBookmarks.some(
        (bookmark) => !isDraftBookmarkId(bookmark.bookmarkId),
    );
    const canExportWorkbook = Boolean(investigationId) &&
        hasSavedBookmark &&
        !bookmarksAreUnsaved;
    const exportHint = !investigationId
        ? "Save the investigation before exporting."
        : bookmarksAreUnsaved
            ? "Save the investigation to include these bookmark changes."
            : !hasSavedBookmark
                ? "Save a bookmark before exporting."
                : "One sheet per bookmark, with the samples in its window.";

    const exportWorkbook = async () => {
        if (!investigationId || !canExportWorkbook) return;
        setBusy(true);
        setError(null);
        try {
            await investigationApi.downloadBookmarkWorkbook(
                investigationId,
                projectId || null,
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to export the workbook.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Stack spacing={1} sx={{ width: "100%", minWidth: 0, p: 1 }}>
            <Typography variant="subtitle2">Investigation</Typography>

            <Alert severity="info" sx={{ py: 0.25, "& .MuiAlert-message": { fontSize: "0.75rem" } }}>
                Bookmark samples from the chart or a breakpoint hit. They stay in an unsaved draft
                until you save the investigation. Excel downloads the saved bookmarks. Project is optional.
            </Alert>

            {setupHint && (
                <Alert severity="warning" sx={{ py: 0.25 }}>
                    {setupHint}
                </Alert>
            )}

            {error && <Alert severity="error">{error}</Alert>}

            <FormControl size="small" fullWidth>
                <InputLabel id="investigation-project-label" shrink>Project</InputLabel>
                <Select
                    labelId="investigation-project-label"
                    label="Project"
                    displayEmpty
                    value={projectId}
                    onChange={(event) => {
                        setProjectId(event.target.value);
                        setInvestigationId("");
                    }}
                >
                    <MenuItem value="">No project</MenuItem>
                    {projects.map((project) => (
                        <MenuItem key={project.projectId} value={project.projectId}>
                            {project.projectName}
                        </MenuItem>
                    ))}
                </Select>
            </FormControl>

            {projects.length === 0 && (
                <Typography variant="caption" color="text.secondary">
                    Investigations can be saved without a project. Use Projects → New Project
                    to create or open a project folder when you want investigations filed on disk.
                </Typography>
            )}

            <TextField
                size="small"
                label="Investigation name"
                value={investigationName}
                onChange={(event) => setInvestigationName(event.target.value)}
                placeholder={recordingName ?? "Investigation name"}
                fullWidth
            />

            <TextField
                size="small"
                label="Description / notes"
                value={descriptionValue}
                onChange={(event) => {
                    const value = event.target.value;
                    if (notes === undefined) setInvestigationDescription(value);
                    onNotesChange?.(value);
                }}
                placeholder="Optional summary of what you are investigating"
                fullWidth
                multiline
                minRows={2}
            />

            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
                <Button
                    size="small"
                    variant="outlined"
                    startIcon={<SaveOutlinedIcon />}
                    disabled={!sessionId || busy}
                    onClick={() => void handleExport()}
                >
                    {investigationId ? "Save investigation" : "Save as investigation"}
                </Button>
                <Button
                    size="small"
                    variant="contained"
                    disabled={!investigationId || busy || navigationBusy || !onOpenInvestigation}
                    onClick={() => {
                        if (!investigationId || !onOpenInvestigation) return;
                        requestInvestigationSwitch({ type: "open" });
                    }}
                >
                    Open investigation
                </Button>
            </Stack>

            <FormControl size="small" fullWidth>
                <InputLabel id="investigation-select-label" shrink>Investigation</InputLabel>
                <Select
                    labelId="investigation-select-label"
                    label="Investigation"
                    value={
                        investigations.some((item) => item.investigationId === investigationId)
                            ? investigationId
                            : ""
                    }
                    onChange={(event) => void handleSelectInvestigation(event.target.value)}
                    displayEmpty
                    renderValue={(value) => {
                        if (!value) {
                            return investigations.length === 0
                                ? "None yet for this recording"
                                : "Select investigation";
                        }
                        const selected = investigations.find(
                            (item) => item.investigationId === value,
                        );
                        return selected?.investigationName ??
                            selected?.recordingName ??
                            value;
                    }}
                >
                    {investigations.map((item) => (
                        <MenuItem key={item.investigationId} value={item.investigationId}>
                            {item.investigationName ?? item.recordingName}
                            {!projectId ? " (no project)" : ""}
                        </MenuItem>
                    ))}
                </Select>
            </FormControl>
            {recordingName && investigations.length === 0 && !loading && (
                <Typography variant="caption" color="text.secondary">
                    No saved investigation for{" "}
                    <strong>{recordingName}</strong>. Load the recording on Recordings and click{" "}
                    <strong>Save as investigation</strong>.
                </Typography>
            )}

            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                    <Typography variant="subtitle2">
                        Bookmarks ({visibleBookmarks.length})
                    </Typography>
                    <Tooltip title={exportHint}>
                        <span>
                            <Button
                                size="small"
                                disabled={!canExportWorkbook || busy || navigationBusy}
                                onClick={() => void exportWorkbook()}
                            >
                                Excel
                            </Button>
                        </span>
                    </Tooltip>
                </Stack>
                <Stack direction="row" spacing={0.5}>
                    <Button
                        size="small"
                        variant="outlined"
                        disabled={!canQuickBookmark || busy || navigationBusy}
                        onClick={() => void handleQuickBookmarkHere()}
                    >
                        Quick bookmark
                    </Button>
                    <Button
                        size="small"
                        startIcon={<AddIcon />}
                        disabled={!canBookmark || busy || navigationBusy}
                        onClick={() => {
                            setEditingBookmark(null);
                            setEditorOpen(true);
                        }}
                    >
                        Add with note…
                    </Button>
                </Stack>
            </Box>

            {loading ? (
                <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
                    <CircularProgress size={24} />
                </Box>
            ) : visibleBookmarks.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
                    {investigationId
                        ? "No bookmarks yet. Pause at an interesting sample and add one."
                        : "Bookmarks stay in this draft until you save the investigation."}
                </Typography>
            ) : (
                <Stack divider={<Divider flexItem />} spacing={0}>
                    {visibleBookmarks.map((bookmark) => {
                        const label = bookmark.title?.trim() ||
                            `Sample ${bookmark.sampleSequence.toLocaleString()}`;

                        return (
                            <Box
                                key={bookmark.bookmarkId}
                                sx={{ display: "flex", alignItems: "flex-start", gap: 0.5 }}
                            >
                                <ListItemButton
                                    dense
                                    disabled={navigationBusy || busy}
                                    onClick={() => onSeek(bookmark.sampleSequence)}
                                    sx={{ flex: 1, alignItems: "flex-start", flexDirection: "column" }}
                                >
                                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                        {label}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary">
                                        #{bookmark.sampleSequence.toLocaleString()} ·{" "}
                                        {formatBookmarkTime(
                                            bookmark.timestampNanoseconds,
                                            timestampOrigin,
                                        )}
                                    </Typography>
                                    {bookmark.annotation && (
                                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                                            {bookmark.annotation}
                                        </Typography>
                                    )}
                                    <BookmarkChartForBookmark
                                        sampleSequence={bookmark.sampleSequence}
                                        sessionId={sessionId}
                                        sessionRecordingId={sessionRecordingId}
                                        sessionSampleCount={sampleCount}
                                        chartChannels={chartChannels}
                                        savedChart={isolateDraft ? null : savedChart}
                                        chart={bookmark.chart}
                                    />
                                </ListItemButton>
                                <Stack direction="row" sx={{ pt: 0.5, flexShrink: 0 }}>
                                    <Tooltip title="Edit bookmark">
                                        <span>
                                            <IconButton
                                                size="small"
                                                disabled={busy || navigationBusy}
                                                onClick={() => {
                                                    setEditingBookmark(bookmark);
                                                    setEditorOpen(true);
                                                }}
                                            >
                                                <EditOutlinedIcon fontSize="small" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                    <Tooltip title="Delete bookmark">
                                        <span>
                                            <IconButton
                                                size="small"
                                                color="error"
                                                disabled={busy || navigationBusy}
                                                onClick={() => void handleDeleteBookmark(bookmark.bookmarkId)}
                                            >
                                                <DeleteOutlineIcon fontSize="small" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                </Stack>
                            </Box>
                        );
                    })}
                </Stack>
            )}

            <Dialog
                open={discardDialogOpen}
                onClose={() => {
                    setDiscardDialogOpen(false);
                    setPendingInvestigationAction(null);
                }}
            >
                <DialogTitle>Save investigation before switching?</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        Bookmarks, notes, breakpoints, or chart layout have not been saved.
                        Save, discard, or stay here.
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button
                        onClick={() => {
                            setDiscardDialogOpen(false);
                            setPendingInvestigationAction(null);
                        }}
                    >
                        Cancel
                    </Button>
                    <Button
                        onClick={() => {
                            void (async () => {
                                const saved = await handleExport();
                                if (!saved) return;
                                const pending = pendingInvestigationAction;
                                setDiscardDialogOpen(false);
                                setPendingInvestigationAction(null);
                                if (!pending) return;
                                if (pending.type === "select") {
                                    void applyInvestigationSelection(pending.investigationId);
                                } else if (onOpenInvestigation && investigationId) {
                                    void onOpenInvestigation(investigationId, projectId);
                                }
                            })();
                        }}
                    >
                        Save and continue
                    </Button>
                    <Button
                        color="warning"
                        onClick={() => {
                            const pending = pendingInvestigationAction;
                            setDiscardDialogOpen(false);
                            setPendingInvestigationAction(null);
                            onDiscardUnsaved?.();
                            if (!pending) return;
                            if (pending.type === "select") {
                                void applyInvestigationSelection(pending.investigationId);
                            } else if (onOpenInvestigation && investigationId) {
                                void onOpenInvestigation(investigationId, projectId);
                            }
                        }}
                    >
                        Discard and continue
                    </Button>
                </DialogActions>
            </Dialog>

            <BookmarkEditorDialog
                open={editorOpen}
                title={editingBookmark ? "Edit bookmark" : "Add bookmark"}
                initialTitle={editingBookmark?.title ?? ""}
                initialAnnotation={editingBookmark?.annotation ?? ""}
                busy={busy}
                onClose={() => {
                    if (busy) return;
                    setEditorOpen(false);
                    setEditingBookmark(null);
                }}
                onSave={(title, annotation) => {
                    if (editingBookmark) {
                        void handleUpdateBookmark(title, annotation);
                    } else {
                        void handleCreateBookmark(title, annotation);
                    }
                }}
            />
        </Stack>
    );
}

function BookmarkChartForBookmark({
    sampleSequence,
    sessionId,
    sessionRecordingId,
    sessionSampleCount,
    chartChannels,
    savedChart,
    chart,
}: {
    sampleSequence: number;
    sessionId?: string | null;
    sessionRecordingId?: string | null;
    sessionSampleCount: number;
    chartChannels: BookmarkChartChannel[];
    savedChart: {
        recordingId: string;
        sampleCount: number;
        channelNames: string[];
        rightAxisNames: string[];
    } | null;
    chart?: BookmarkChartState | null;
}) {
    const frozen = chart && chart.channelNames.length > 0 && chart.windowCount > 0
        ? chart
        : null;
    const recordingId = savedChart?.recordingId || sessionRecordingId || null;
    const totalSamples = savedChart?.sampleCount || sessionSampleCount;
    if (frozen && recordingId && totalSamples > 0) {
        return (
            <BookmarkSpanChart
                recordingId={recordingId}
                sampleSequence={sampleSequence}
                sampleCount={totalSamples}
                windowStart={frozen.windowStart}
                windowCount={frozen.windowCount}
                channelNames={frozen.channelNames}
                rightAxisNames={bookmarkChartRightNames(frozen)}
            />
        );
    }

    const sameRecording = Boolean(
        sessionId &&
        sessionRecordingId &&
        savedChart &&
        sessionRecordingId === savedChart.recordingId,
    );

    if ((sameRecording || !savedChart) && sessionId && sessionSampleCount > 0 && chartChannels.length > 0) {
        return (
            <BookmarkSpanChart
                sessionId={sessionId}
                sampleSequence={sampleSequence}
                sampleCount={sessionSampleCount}
                channels={chartChannels}
            />
        );
    }

    if (savedChart && savedChart.sampleCount > 0) {
        return (
            <BookmarkSpanChart
                recordingId={savedChart.recordingId}
                sampleSequence={sampleSequence}
                sampleCount={savedChart.sampleCount}
                channelNames={savedChart.channelNames}
                rightAxisNames={savedChart.rightAxisNames}
            />
        );
    }

    return null;
}