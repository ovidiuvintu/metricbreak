import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Alert,
    Box,
    Button,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    FormControl,
    InputLabel,
    MenuItem,
    Select,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import AddIcon from "@mui/icons-material/Add";
import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";

import { projectApi } from "../projects/projectApi";
import type { ProjectSummary } from "../projects/projectTypes";
import { investigationApi } from "./investigationApi";
import type {
    InvestigationBookmark,
    InvestigationHit,
    InvestigationSummary,
    InvestigationUiState,
} from "./investigationTypes";
import { formatBookmarkTime } from "./formatBookmarkTime";
import { BookmarkEditorDialog } from "./BookmarkEditorDialog";
import { InvestigationBookmarksList } from "./InvestigationBookmarksList";
import {
    loadInvestigationSelection,
    saveInvestigationSelection,
} from "./investigationSelectionStorage";
import type { PendingBookmarkChanges } from "./investigationDraft";
import {
    hasPendingBookmarkChanges,
    mergeVisibleBookmarks,
    suggestedInvestigationName,
} from "./investigationDraft";
import { useWorkspace } from "../../workspace/WorkspaceProvider";

type ExportFormat = "excel" | "html" | "json";

interface InvestigationPanelProps {
    view?: "all" | "analysis" | "bookmarks";
    sessionId: string | null;
    recordingName: string | null;
    currentSequence: number | null;
    currentTimestampNanoseconds: number | null;
    timestampOrigin: "Unix" | "Elapsed";
    navigationBusy: boolean;
    setupHint?: string | null;
    selectedChannelIds: string[];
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
    name?: string;
    onNameChange?: (value: string) => void;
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
    }) => Promise<string | void>;
    onDiscardUnsaved?: () => void;
    linkedProjectId?: string | null;
    savedRevision?: number;
}

export function InvestigationPanel({
    view = "all",
    sessionId,
    recordingName,
    currentSequence,
    currentTimestampNanoseconds,
    timestampOrigin,
    navigationBusy,
    setupHint,
    selectedChannelIds,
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
    name,
    onNameChange,
    notes,
    onNotesChange,
    onNotesBaseline,
    onCaptureBookmark,
    onEditBookmark,
    onDeleteBookmark,
    onPersistInvestigation,
    onDiscardUnsaved,
    linkedProjectId = null,
    savedRevision = 0,
}: InvestigationPanelProps) {
  const domainText = useDomainText();
    const { context, setActiveInvestigation } = useWorkspace();
    const appliedContextInvestigation = useRef<string | null>(null);
    const [projects, setProjects] = useState<ProjectSummary[]>([]);
    const [projectId, setProjectId] = useState("");
    const [investigationName, setInvestigationName] = useState("");
    const [investigationDescription, setInvestigationDescription] = useState("");
    const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
    const [investigationId, setInvestigationId] = useState("");
    const [savedEvidence, setSavedEvidence] = useState<{ investigationId: string; projectId: string; hit: InvestigationHit | null } | null>(null);
    const evidenceLoad = useRef(0);
    const [bookmarks, setBookmarks] = useState<InvestigationBookmark[]>([]);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [exportChoice, setExportChoice] = useState<{
        format: ExportFormat;
        sessionId: string | null;
        investigationId: string;
    } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [bookmarkTarget, setBookmarkTarget] = useState<{ sessionId: string | null; sequence: number; timestamp: number } | null>(null);
    const [pendingBookmarkDelete, setPendingBookmarkDelete] = useState<{ id: string; sessionId: string | null; investigationId: string | null } | null>(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const [editorOwner, setEditorOwner] = useState<string | null>(null);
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
            setError(err instanceof Error ? err.message : domainText("Unable to load projects."));
        }
    }, [projectId, domainText]);

    const loadInvestigations = useCallback(async () => {
        if (view !== "all") return;
        setLoading(true);
        setError(null);

        try {
            const response = projectId
                ? await investigationApi.listProjectInvestigations(projectId)
                : await investigationApi.listWorkspaceInvestigations();

            const items = recordingName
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
    }, [view, projectId, recordingName, investigationId, isolateDraft]);

    const loadBookmarks = useCallback(async () => {
        const generation = ++evidenceLoad.current;
        if (!investigationId) {
            setBookmarks([]);
            setSavedEvidence(null);
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const [response, document] = await Promise.all([
                investigationApi.listBookmarks(investigationId, projectId || null),
                investigationApi.getInvestigation(investigationId, projectId || null),
            ]);
            if (generation !== evidenceLoad.current) return;
            setBookmarks(response.bookmarks);
            setSavedEvidence({ investigationId, projectId, hit: document.session.breakpointHit ?? null });
        } catch (err) {
            if (generation !== evidenceLoad.current) return;
            setSavedEvidence(null);
            setError(err instanceof Error ? err.message : "Unable to load saved investigation evidence.");
        } finally {
            if (generation === evidenceLoad.current) setLoading(false);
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
        if (!context.investigationId) {
            if (linkedProjectId && isolateDraft) setProjectId(linkedProjectId);
            return;
        }
        if (appliedContextInvestigation.current === context.investigationId) return;
        appliedContextInvestigation.current = context.investigationId;
        setInvestigationId(context.investigationId);
        if (context.investigationName) setInvestigationName(context.investigationName);
        setProjectId(linkedProjectId ?? "");
    }, [context.investigationId, context.investigationName, linkedProjectId, isolateDraft]);

    useEffect(() => {
        if (view !== "all" || !recordingName || isolateDraft) return;
        const saved = loadInvestigationSelection(recordingName);
        if (saved) {
            setProjectId(saved.projectId);
            setInvestigationId(saved.investigationId);
        }
    }, [view, recordingName, isolateDraft]);

    useEffect(() => {
        void loadInvestigations();
    }, [loadInvestigations]);

    const invalidateEvidenceLoad = useCallback(() => { evidenceLoad.current++; }, []);
    useEffect(() => {
        void loadBookmarks();
        return invalidateEvidenceLoad;
    }, [loadBookmarks, savedRevision, invalidateEvidenceLoad]);

    useEffect(() => {
        if (!recordingName || !investigationId) return;
        saveInvestigationSelection({
            recordingName,
            projectId,
            investigationId,
        });
    }, [recordingName, projectId, investigationId]);

    const nameValue = name !== undefined ? name : investigationName;
    const descriptionValue = notes !== undefined ? notes : investigationDescription;

    const saveInvestigation = async (): Promise<string | null> => {
        if (!sessionId) return null;

        const name = nameValue.trim();
        if (!name) {
            setError("Enter an investigation name.");
            return null;
        }

        setError(null);

        try {
            const description = descriptionValue.trim() || null;
            if (onPersistInvestigation) {
                const savedId = await onPersistInvestigation({
                    name,
                    description,
                    projectId: projectId || null,
                    investigationId: isolateDraft ? null : (investigationId || null),
                });
                const id = typeof savedId === "string" && savedId
                    ? savedId
                    : investigationId;
                if (!id) return null;
                setInvestigationId(id);
                setInvestigationName(name);
                setInvestigationDescription(description ?? "");
                return id;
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
            return response.investigationId;
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to export investigation.");
            return null;
        }
    };

    const handleExport = async (): Promise<boolean> => {
        setBusy(true);
        try {
            return (await saveInvestigation()) !== null;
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

    const bookmarkOwner = (sessionId ?? "") + ":" + (investigationId ?? "");

    const handleQuickBookmarkHere = () => {
        if (currentSequence == null || currentTimestampNanoseconds == null) return;
        if (!onCaptureBookmark) {
            setError(domainText("Bookmarking is unavailable until a recording is open."));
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
        if (!bookmarkTarget || bookmarkTarget.sessionId !== sessionId || editorOwner !== bookmarkOwner || busy) return;

        if (onCaptureBookmark) {
            setError(null);
            onCaptureBookmark({
                sampleSequence: bookmarkTarget.sequence,
                timestampNanoseconds: bookmarkTarget.timestamp,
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
                    sampleSequence: bookmarkTarget.sequence,
                    timestampNanoseconds: bookmarkTarget.timestamp,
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
        if (!editingBookmark || editorOwner !== bookmarkOwner || busy) return;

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
    const canExportCurrentWorkbook = Boolean(sessionId) && (visibleBookmarks.length > 0 || Boolean(breakpointHit));
    const evidenceIsCurrent = savedEvidence?.investigationId === investigationId && savedEvidence.projectId === projectId;
    const savedHit = evidenceIsCurrent ? savedEvidence.hit : null;
    const canExportSavedWorkbook = Boolean(investigationId) && evidenceIsCurrent && (bookmarks.length > 0 || Boolean(savedHit));
    const hitChanged = Boolean(breakpointHit) && (!savedHit ||
        savedHit.sequenceNumber !== breakpointHit?.sequenceNumber ||
        savedHit.breakpointId !== breakpointHit?.breakpointId ||
        savedHit.label !== breakpointHit?.label);
    const canExportWorkbook = canExportCurrentWorkbook || canExportSavedWorkbook;
    const canExportHtml = Boolean(sessionId || investigationId);
    const canExportJson = Boolean(sessionId || investigationId);
    const exportNeedsSave = !investigationId || bookmarksAreUnsaved ||
        Boolean(isInvestigationDirty?.() || isUiStateDirty?.());
    const activeExportChoice = exportChoice?.sessionId === sessionId &&
        exportChoice.investigationId === investigationId ? exportChoice : null;

    const exportInvestigation = async (format: ExportFormat, saveFirst: boolean) => {
        setExportChoice(null);
        setBusy(true);
        setError(null);
        try {
            const id = saveFirst ? await saveInvestigation() : investigationId;
            if (!id) return;
            if (format === "excel") {
                await investigationApi.downloadBookmarkWorkbook(id, projectId || null);
            } else if (format === "json") {
                await investigationApi.downloadJson(id, projectId || null);
            } else {
                await investigationApi.downloadHtmlReport(id, projectId || null);
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to download the investigation export.");
        } finally {
            setBusy(false);
        }
    };

    const requestExport = (format: ExportFormat) => {
        if (exportNeedsSave || (format === "excel" && canExportCurrentWorkbook && (!canExportSavedWorkbook || hitChanged))) {
            setExportChoice({ format, sessionId, investigationId });
        } else {
            void exportInvestigation(format, false);
        }
    };

    return (
        <Stack spacing={1} sx={{ width: "100%", minWidth: 0, p: 1 }}>
            {view === "bookmarks" && <Typography variant="subtitle2">Bookmarks</Typography>}

            <Alert severity="info" sx={{ py: 0.25, "& .MuiAlert-message": { fontSize: "0.75rem" } }}>{domainText("Bookmark samples from the chart or a breakpoint hit. Excel includes an audit summary and charts for saved breakpoint hits and bookmarks. HTML report downloads printable engineering evidence, charts, and notes (open it in your browser to print or save as PDF); JSON downloads the saved investigation document. Save without a project, or choose a project when this investigation should live with that project's recordings.")}</Alert>

            {setupHint && (
                <Alert severity="warning" sx={{ py: 0.25 }}>
                    {setupHint}
                </Alert>
            )}

            {error && <Alert severity="error">{error}</Alert>}

            {view === "all" && <>
            <FormControl size="small" fullWidth>
                <InputLabel id="investigation-project-label" shrink>{domainText("Project")}</InputLabel>
                <Select
                    labelId="investigation-project-label"
                    label={domainText("Project")}
                    displayEmpty
                    value={projects.some((project) => project.projectId === projectId) ? projectId : ""}
                    onChange={(event) => {
                        setProjectId(event.target.value);
                        setInvestigationId("");
                    }}
                >
                    <MenuItem value="">{domainText("No project")}</MenuItem>
                    {projects.map((project) => (
                        <MenuItem key={project.projectId} value={project.projectId}>
                            {project.projectName}
                        </MenuItem>
                    ))}
                </Select>
            </FormControl>

            {projects.length === 0 && (
                <Typography variant="caption" color="text.secondary">{domainText("No project keeps this investigation in the workspace. Create a project from the toolbar when you want to organize it there.")}</Typography>
            )}

            </>}

            {view !== "bookmarks" && <>
            <TextField
                size="small"
                label="Investigation name"
                value={nameValue}
                onChange={(event) => {
                    const value = event.target.value;
                    if (name === undefined) setInvestigationName(value);
                    onNameChange?.(value);
                }}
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

            {view === "all" && <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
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
            </Stack>}
            </>}

            {view === "all" && <>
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
                            {!projectId ? domainText(" (no project)") : ""}
                        </MenuItem>
                    ))}
                </Select>
            </FormControl>
            {recordingName && investigations.length === 0 && !loading && (
                <Typography variant="caption" color="text.secondary">
                    No saved investigation for{" "}
                    <strong>{recordingName}</strong>{domainText(". Load the recording on Recordings and click")}{" "}
                    <strong>Save as investigation</strong>.
                </Typography>
            )}

            </>}

            {view !== "analysis" && <>
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                    <Typography variant="subtitle2">
                        Bookmarks ({visibleBookmarks.length})
                    </Typography>
                    <Tooltip title={canExportWorkbook ? "Download an Excel audit workbook with saved hit and bookmark evidence." : "Save a breakpoint hit or bookmark a sample before exporting."}>
                        <span>
                            <Button
                                size="small"
                                disabled={!canExportWorkbook || busy || navigationBusy}
                                onClick={() => requestExport("excel")}
                            >
                                Excel
                            </Button>
                        </span>
                    </Tooltip>
                    <Tooltip title="Download the last saved investigation revision as JSON.">
                        <span>
                            <Button
                                size="small"
                                variant="outlined"
                                disabled={!canExportJson || busy || navigationBusy}
                                onClick={() => requestExport("json")}
                            >
                                JSON
                            </Button>
                        </span>
                    </Tooltip>
                    <Tooltip title="Download a standalone report with the replay evidence, charts, and notes.">
                        <span>
                            <Button
                                size="small"
                                variant="outlined"
                                disabled={!canExportHtml || busy || navigationBusy}
                                onClick={() => requestExport("html")}
                            >
                                HTML report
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
                            if (currentSequence == null || currentTimestampNanoseconds == null) return;
                            setBookmarkTarget({ sessionId, sequence: currentSequence, timestamp: currentTimestampNanoseconds });
                            setEditingBookmark(null);
                            setEditorOwner(bookmarkOwner);
                            setEditorOpen(true);
                        }}
                    >
                        Add with note
                    </Button>
                </Stack>
            </Box>

            <InvestigationBookmarksList
                bookmarks={visibleBookmarks}
                loading={loading}
                disabled={busy || navigationBusy}
                saved={Boolean(investigationId)}
                timestampOrigin={timestampOrigin}
                currentSequence={currentSequence}
                onSeek={onSeek}
                onEdit={(bookmark) => {
                    setEditingBookmark(bookmark);
                    setEditorOwner(bookmarkOwner);
                    setEditorOpen(true);
                }}
                onDelete={(id) => setPendingBookmarkDelete({ id, sessionId, investigationId })}
            />
            </>}

            <ModalDialog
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
            </ModalDialog>

            <ModalDialog open={activeExportChoice !== null} onClose={() => setExportChoice(null)} aria-labelledby="investigation-export-title">
                <DialogTitle id="investigation-export-title">
                    {activeExportChoice?.format === "excel"
                        ? "Export Excel workbook"
                        : activeExportChoice?.format === "json"
                            ? "Export investigation JSON"
                            : "Export HTML report"}
                </DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {investigationId
                            ? "This investigation has unsaved changes. Choose which revision to export."
                            : "Save this investigation to create a revision for the export."}
                    </DialogContentText>
                    {activeExportChoice?.format === "excel" && !canExportCurrentWorkbook && (
                        <DialogContentText>The current draft has no breakpoint hit or bookmarks to export.</DialogContentText>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setExportChoice(null)}>Cancel</Button>
                    {activeExportChoice && investigationId &&
                        (activeExportChoice.format !== "excel" || canExportSavedWorkbook) && (
                            <Button onClick={() => void exportInvestigation(activeExportChoice.format, false)}>
                                Export last saved revision
                            </Button>
                        )}
                    {activeExportChoice && sessionId &&
                        (activeExportChoice.format !== "excel" || canExportCurrentWorkbook) && (
                            <Button variant="contained" onClick={() => void exportInvestigation(activeExportChoice.format, true)}>
                                Save and export
                            </Button>
                        )}
                </DialogActions>
            </ModalDialog>

            <ModalDialog
                open={pendingBookmarkDelete !== null && pendingBookmarkDelete.sessionId === sessionId &&
                    pendingBookmarkDelete.investigationId === investigationId}
                onClose={() => setPendingBookmarkDelete(null)}
            >
                <DialogTitle>Delete bookmark?</DialogTitle>
                <DialogContent>Remove this observation from the investigation.</DialogContent>
                <DialogActions>
                    <Button onClick={() => setPendingBookmarkDelete(null)}>Cancel</Button>
                    <Button color="error" onClick={() => {
                        if (!pendingBookmarkDelete || pendingBookmarkDelete.sessionId !== sessionId ||
                            pendingBookmarkDelete.investigationId !== investigationId) return;
                        const id = pendingBookmarkDelete.id;
                        setPendingBookmarkDelete(null);
                        void handleDeleteBookmark(id);
                    }}>Delete bookmark</Button>
                </DialogActions>
            </ModalDialog>

            <BookmarkEditorDialog
                open={editorOpen && editorOwner === bookmarkOwner}
                title={editingBookmark ? "Edit bookmark" : "Add bookmark"}
                sampleLabel={editingBookmark
                    ? "Sample " + editingBookmark.sampleSequence + " · " + formatBookmarkTime(editingBookmark.timestampNanoseconds, timestampOrigin)
                    : bookmarkTarget
                        ? "Sample " + bookmarkTarget.sequence + " · " + formatBookmarkTime(bookmarkTarget.timestamp, timestampOrigin)
                        : undefined}
                initialTitle={editingBookmark ? editingBookmark.title ?? "" : bookmarkTarget ? "Sample " + bookmarkTarget.sequence : ""}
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
