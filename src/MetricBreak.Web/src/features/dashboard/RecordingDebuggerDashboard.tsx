import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useSessionHandoff } from "../recordings/useSessionHandoff";
import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import {
    Alert,
    Box,
    Button,
    Card,
    CardContent,
    Chip,
    CircularProgress,
    LinearProgress,
    List,
    ListItemButton,
    ListItemText,
    Stack,
    Typography,
} from "@mui/material";
import PlayArrowOutlinedIcon from "@mui/icons-material/PlayArrowOutlined";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

import type { Breakpoint, CompositeBreakpoint } from "../recordings/breakpointApi";
import { recordingApi } from "../recordings/recordingApi";
import { recordingCatalogApi, type RecordingCatalogItem } from "../recordings/recordingCatalogApi";
import type { CreateSessionResponse } from "../recordings/recordingTypes";
import type { SessionState } from "../recordings/sessionTypes";
import { investigationApi } from "../investigations/investigationApi";
import { loadInvestigationSelection } from "../investigations/investigationSelectionStorage";
import type { InvestigationBookmark } from "../investigations/investigationTypes";
import { formatBookmarkTime } from "../investigations/formatBookmarkTime";
import { formatRecordingDuration } from "./formatDuration";
import { InvestigationsResumeList } from "../investigations/InvestigationsResumeList";

interface RecordingDebuggerDashboardProps {
    session: SessionState | null;
    projectId?: string | null;
    channelCount: number;
    breakpoints: Breakpoint[];
    compositeBreakpoints: CompositeBreakpoint[];
    onImport: () => void;
    onOpenTriage: () => void;
    onQuickOpenFile: (file: File) => void;
    quickOpenBusy?: boolean;
    onTrySample?: () => void;
    onExploreStageForensics?: () => void;
    onExploreFracTreatment?: () => void;
    onOpenRecording?: (response: CreateSessionResponse) => void;
    onResumeDebugging: () => void;
    onManageBreakpoints: () => void;
    onOpenInvestigations: () => void;
    onGoToSample: (sequence: number) => void;
    bookmarkRefreshKey?: number;
    onOpenInvestigation?: (
        investigationId: string,
        projectId: string,
    ) => Promise<void>;
    openInvestigationBusy?: boolean;
    liveBookmarks?: InvestigationBookmark[];
    investigationLabel?: string | null;
    bookmarksAreDraft?: boolean;
}

function executionLabel(state: string): string {
    switch (state.toLowerCase()) {
        case "playing":
            return "Playing";
        case "paused":
            return "Paused";
        default:
            return "Ready";
    }
}

export function RecordingDebuggerDashboard({
    session, projectId,
    channelCount,
    breakpoints,
    compositeBreakpoints,
    onImport,
    onOpenTriage,
    onQuickOpenFile,
    quickOpenBusy = false,
    onTrySample,
    onExploreStageForensics,
    onExploreFracTreatment,
    onOpenRecording,
    onResumeDebugging,
    onManageBreakpoints,
    onOpenInvestigations,
    onGoToSample,
    bookmarkRefreshKey = 0,
    onOpenInvestigation,
    openInvestigationBusy = false,
    liveBookmarks,
    investigationLabel = null,
    bookmarksAreDraft = false,
}: RecordingDebuggerDashboardProps) {
  const domainText = useDomainText();
    const [durationLabel, setDurationLabel] = useState<string | null>(null);
    const [bookmarks, setBookmarks] = useState<InvestigationBookmark[]>([]);
    const [activeInvestigationName, setActiveInvestigationName] = useState<string | null>(null);

    const timestampOrigin = session?.timestampOrigin ?? "Unix";

    useEffect(() => {
        if (!session || session.sampleCount <= 1) {
            setDurationLabel(null);
            return;
        }

        let cancelled = false;

        void (async () => {
            try {
                const [start, end] = await Promise.all([
                    recordingApi.getSamples(session.sessionId, 0, 1),
                    recordingApi.getSamples(
                        session.sessionId,
                        Math.max(0, session.sampleCount - 1),
                        1,
                    ),
                ]);

                if (cancelled) return;

                const first = start.samples[0];
                const last = end.samples[0];
                if (!first || !last) return;

                setDurationLabel(
                    formatRecordingDuration(
                        first.timestampNanoseconds,
                        last.timestampNanoseconds,
                        session.sampleCount,
                    ),
                );
            } catch {
                if (!cancelled) setDurationLabel(null);
            }
        })();

        return () => { cancelled = true; };
    }, [session]);

    useEffect(() => {
        if (!session || liveBookmarks) {
            if (!session) {
                setBookmarks([]);
                setActiveInvestigationName(null);
            }
            return;
        }

        const selection = loadInvestigationSelection(session.recordingName);
        if (!selection?.projectId || (projectId && selection.projectId !== projectId)) {
            setBookmarks([]);
            setActiveInvestigationName(null);
            return;
        }

        let cancelled = false;
        const selectedProjectId = selection.projectId;

        void (async () => {
            try {
                const investigationsPromise = investigationApi.listProjectInvestigations(selectedProjectId);

                const [investigations, bookmarkResponse] = await Promise.all([
                    investigationsPromise,
                    investigationApi.listBookmarks(
                        selection.investigationId,
                        selection.projectId || null,
                    ),
                ]);

                if (cancelled) return;

                const investigation = investigations.investigations.find(
                    (item) => item.investigationId === selection.investigationId,
                );

                setActiveInvestigationName(investigation?.recordingName ?? session.recordingName);
                setBookmarks(bookmarkResponse.bookmarks);
            } catch {
                if (!cancelled) {
                    setBookmarks([]);
                    setActiveInvestigationName(null);
                }
            }
        })();

        return () => { cancelled = true; };
    }, [session, bookmarkRefreshKey, liveBookmarks, investigationLabel, projectId]);

    const breakpointStats = useMemo(() => {
        const all = [
            ...breakpoints.map((item) => item.isEnabled),
            ...compositeBreakpoints.map((item) => item.isEnabled),
        ];
        const enabled = all.filter(Boolean).length;
        return { total: all.length, enabled, disabled: all.length - enabled };
    }, [breakpoints, compositeBreakpoints]);

    const displayedBookmarks = liveBookmarks ?? bookmarks;
    const displayedInvestigationName = liveBookmarks
        ? investigationLabel
        : activeInvestigationName;

    const latestBookmark = useMemo(() => {
        if (displayedBookmarks.length === 0) return null;
        return [...displayedBookmarks].sort(
            (a, b) => Date.parse(b.modifiedAtUtc) - Date.parse(a.modifiedAtUtc),
        )[0];
    }, [displayedBookmarks]);

    if (!session) {
        return (
            <QuickOpenSurface busy={quickOpenBusy} onFile={onQuickOpenFile}>
            <Box
                sx={{
                    display: "flex",
                    flex: 1,
                    minHeight: 0,
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "safe center",
                    gap: 1.5,
                    px: 2,
                    textAlign: "center",
                    overflow: "auto",
                }}
            >
                <Typography variant="h6">{domainText("Recording Dashboard")}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 480 }}>{domainText("Learn the debugger with Pump Trip (beginner), or drop a CSV here to investigate it without a project.")}</Typography>
                {onExploreStageForensics && (
                    <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 480 }}>{domainText("Stage Forensics (intermediate) explores four synthetic three-hour recordings.")}</Typography>
                )}
                {onExploreFracTreatment && (
                    <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 480 }}>{domainText("Advanced Frac Treatment: a 90-minute treatment with operational stages and four planted faults.")}</Typography>
                )}
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", justifyContent: "center" }}>
                    {onTrySample && (
                        <Button
                            variant="contained"
                            size="small"
                            onClick={onTrySample}
                            disabled={quickOpenBusy}
                        >
                            Try the sample
                        </Button>
                    )}
                    {onExploreStageForensics && (
                        <Button variant="outlined" size="small"
                            onClick={onExploreStageForensics} disabled={quickOpenBusy}
                        >
                            Explore Stage Forensics
                        </Button>
                    )}
                    {onExploreFracTreatment && (
                        <Button variant="outlined" size="small"
                            onClick={onExploreFracTreatment} disabled={quickOpenBusy}
                        >
                            Explore Advanced Frac Treatment
                        </Button>
                    )}
                    <Button
                        component="label"
                        variant="outlined"
                        size="small"
                        startIcon={<UploadFileIcon />}
                        disabled={quickOpenBusy}
                    >
                        {quickOpenBusy ? "Opening..." : "Open CSV"}
                        <input
                            type="file"
                            accept=".csv,text/csv"
                            hidden
                            onChange={(event) => {
                                const selected = event.target.files?.[0];
                                event.target.value = "";
                                if (selected) onQuickOpenFile(selected);
                            }}
                        />
                    </Button>
                    <Button
                        variant="outlined"
                        size="small"
                        onClick={onImport}
                        disabled={quickOpenBusy}
                    >
                        Import options
                    </Button>
                    <Button
                        variant="outlined"
                        size="small"
                        onClick={onOpenTriage}
                        disabled={quickOpenBusy}
                    >{domainText("Triage files")}</Button>
                </Stack>
                {onOpenInvestigation && (
                    <Box sx={{ mt: 2, width: "100%", maxWidth: 420, textAlign: "left" }}>
                        <InvestigationsResumeList
                            busy={openInvestigationBusy}
                            onOpen={onOpenInvestigation}
                            limit={4}
                        />
                    </Box>
                )}
            </Box>
            </QuickOpenSurface>
        );
    }

    const sequence = session.currentSample.sequence;
    const progress = session.sampleCount > 0
        ? ((sequence + 1) / session.sampleCount) * 100
        : 0;

    const clockLabel = formatBookmarkTime(
        session.currentSample.timestampNanoseconds,
        timestampOrigin,
    );

    const timestampFormatLabel =
        timestampOrigin === "Elapsed"
            ? "Relative elapsed"
            : "ISO-8601 UTC";

    return (
        <QuickOpenSurface busy={quickOpenBusy} onFile={onQuickOpenFile}>
        <Box
            sx={{
                flex: 1,
                minHeight: 0,
                height: "100%",
                display: "flex",
                flexDirection: "column",
                gap: 1,
                maxWidth: 1120,
                mx: "auto",
                width: "100%",
                py: 0.25,
                overflow: "auto",
            }}
        >
            <Box sx={{ flexShrink: 0 }}>
                <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ letterSpacing: 1, textTransform: "uppercase" }}
                >{domainText("Recording Dashboard")}</Typography>
                <Box
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: 1,
                        flexWrap: "wrap",
                        mt: 0.25,
                    }}
                >
                    <Typography
                        variant="h6"
                        noWrap
                    >
                        {session.recordingName}
                    </Typography>
                    <Chip
                        label={executionLabel(session.executionState)}
                        size="small"
                        color="info"
                        sx={{ height: 22 }}
                    />
                </Box>

                <Box
                    sx={{
                        display: "grid",
                        gridTemplateColumns: {
                            xs: "repeat(2, minmax(0, 1fr))",
                            sm: "repeat(4, minmax(0, 1fr))",
                        },
                        gap: 1,
                        mt: 1.25,
                    }}
                >
                    <MetricTile label="Samples" value={session.sampleCount.toLocaleString()} />
                    <MetricTile label="Channels" value={channelCount.toLocaleString()} />
                    <MetricTile label="Duration" value={durationLabel ?? "—"} />
                    <MetricTile label="Timestamps" value={timestampFormatLabel} />
                </Box>
            </Box>

            <Box
                sx={{
                    flex: 1,
                    minHeight: 0,
                    display: "grid",
                    gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 300px" },
                    gridTemplateRows: { xs: "auto minmax(180px, 1fr)", lg: "minmax(0, 1fr)" },
                    gap: 1.25,
                }}
            >
            <Box
                sx={{
                    minHeight: 280,
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gridTemplateRows: "1fr 1fr",
                    gap: 1.25,
                }}
            >
                <SectionCard
                    title="Replay position"
                    sx={{ display: "flex", flexDirection: "column", minHeight: 0 }}
                >
                    <Stack spacing={0.75} sx={{ flex: 1, minHeight: 0, justifyContent: "center" }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                            Sample {sequence.toLocaleString()} / {session.sampleCount.toLocaleString()}
                        </Typography>
                        <LinearProgress
                            variant="determinate"
                            value={Math.min(100, Math.max(0, progress))}
                            sx={{ height: 5, borderRadius: 1 }}
                        />
                        <Typography variant="caption" color="text.secondary" noWrap>
                            {clockLabel}
                        </Typography>
                        <Button
                            variant="contained"
                            size="small"
                            startIcon={<PlayArrowOutlinedIcon />}
                            onClick={onResumeDebugging}
                            sx={{ mt: 0.5, alignSelf: "flex-start" }}
                        >
                            Resume debugging
                        </Button>
                    </Stack>
                </SectionCard>

                <SectionCard
                    title="Breakpoints"
                    action={(
                        <Button
                            size="small"
                            sx={{ minWidth: 0, px: 0.5, fontSize: "0.7rem" }}
                            endIcon={<ChevronRightIcon fontSize="small" />}
                            onClick={onManageBreakpoints}
                        >
                            Manage
                        </Button>
                    )}
                >
                    <Stack spacing={0.25} sx={{ justifyContent: "center", flex: 1 }}>
                        <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.1 }}>
                            {breakpointStats.total}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                            {breakpointStats.enabled} enabled · {breakpointStats.disabled} disabled
                        </Typography>
                    </Stack>
                </SectionCard>

                <SectionCard
                    title="Investigation"
                    action={(
                        <Button
                            size="small"
                            sx={{ minWidth: 0, px: 0.5, fontSize: "0.7rem" }}
                            endIcon={<ChevronRightIcon fontSize="small" />}
                            onClick={onOpenInvestigations}
                        >
                            Open
                        </Button>
                    )}
                >
                    <Stack spacing={0.25} sx={{ justifyContent: "center", flex: 1, minWidth: 0 }}>
                        <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.1 }}>
                            {displayedBookmarks.length}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" noWrap>
                            {bookmarksAreDraft ? "Draft bookmarks" : "Saved bookmarks"}
                            {displayedInvestigationName ? ` · ${displayedInvestigationName}` : ""}
                        </Typography>
                    </Stack>
                </SectionCard>

                <SectionCard title="Continue investigating">
                    {latestBookmark ? (
                        <Stack spacing={0.5} sx={{ justifyContent: "center", flex: 1, minWidth: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                                {latestBookmark.title?.trim() ||
                                    `Sample ${latestBookmark.sampleSequence.toLocaleString()}`}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" noWrap>
                                Sample {latestBookmark.sampleSequence.toLocaleString()} ·{" "}
                                {formatBookmarkTime(
                                    latestBookmark.timestampNanoseconds,
                                    timestampOrigin,
                                )}
                            </Typography>
                            <Button
                                size="small"
                                sx={{ alignSelf: "flex-start", mt: 0.25 }}
                                onClick={() => onGoToSample(latestBookmark.sampleSequence)}
                            >
                                Go to bookmark
                            </Button>
                        </Stack>
                    ) : (
                        <Typography variant="caption" color="text.secondary" sx={{ m: "auto 0" }}>
                            No bookmarks yet. Bookmark a sample on the chart.
                        </Typography>
                    )}
                </SectionCard>
            </Box>
            <StartAnotherRecording
                currentRecordingId={session.recordingId}
                projectId={projectId}
                busy={quickOpenBusy}
                onTrySample={onTrySample}
                onExploreStageForensics={onExploreStageForensics}
                onExploreFracTreatment={onExploreFracTreatment}
                onImport={onImport}
                onQuickOpenFile={onQuickOpenFile}
                onOpenRecording={onOpenRecording}
            />
            </Box>
        </Box>
        </QuickOpenSurface>
    );
}

function QuickOpenSurface({
    children,
    busy,
    onFile,
}: {
    children: ReactNode;
    busy: boolean;
    onFile: (file: File) => void;
}) {
    const [dragDepth, setDragDepth] = useState(0);
    const dragging = dragDepth > 0;

    const acceptsFiles = (event: DragEvent) =>
        Array.from(event.dataTransfer?.types ?? []).includes("Files");

    const handleDragEnter = (event: DragEvent) => {
        if (!acceptsFiles(event) || busy) return;
        event.preventDefault();
        setDragDepth((depth) => depth + 1);
    };

    const handleDragOver = (event: DragEvent) => {
        if (!acceptsFiles(event) || busy) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
    };

    const handleDragLeave = (event: DragEvent) => {
        if (!acceptsFiles(event)) return;
        event.preventDefault();
        setDragDepth((depth) => Math.max(0, depth - 1));
    };

    const handleDrop = (event: DragEvent) => {
        event.preventDefault();
        setDragDepth(0);
        if (busy) return;
        const file = event.dataTransfer.files?.[0];
        if (file) onFile(file);
    };

    return (
        <Box
            data-quick-open="true"
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            sx={{
                position: "relative",
                flex: 1,
                minHeight: 0,
                width: "100%",
                display: "flex",
                flexDirection: "column",
                outline: dragging ? "2px dashed" : "none",
                outlineColor: "primary.main",
                outlineOffset: -6,
                borderRadius: 1,
            }}
        >
            {children}
            {dragging && (
                <Box
                    sx={{
                        position: "absolute",
                        inset: 8,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: 1,
                        bgcolor: "action.hover",
                        pointerEvents: "none",
                        zIndex: 2,
                    }}
                >
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                        Drop CSV to set up a session
                    </Typography>
                </Box>
            )}
        </Box>
    );
}

function StartAnotherRecording({
    currentRecordingId, projectId,
    busy,
    onTrySample,
    onExploreStageForensics,
    onExploreFracTreatment,
    onImport,
    onQuickOpenFile,
    onOpenRecording,
}: {
    currentRecordingId: string;
    projectId?: string | null;
    busy: boolean;
    onTrySample?: () => void;
    onExploreStageForensics?: () => void;
    onExploreFracTreatment?: () => void;
    onImport: () => void;
    onQuickOpenFile: (file: File) => void;
    onOpenRecording?: (response: CreateSessionResponse) => void;
}) {
  const domainText = useDomainText();
    const beginHandoff = useSessionHandoff();
    const [items, setItems] = useState<RecordingCatalogItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [openingId, setOpeningId] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(null);
        void (projectId ? recordingCatalogApi.list(projectId) : recordingCatalogApi.list())
            .then((response) => {
                if (!cancelled) setItems(response.recordings);
            })
            .catch((err: unknown) => {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : domainText("Unable to load recordings."));
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [currentRecordingId, projectId, domainText]);

    const openItem = async (item: RecordingCatalogItem) => {
        if (!onOpenRecording || item.recordingId === currentRecordingId || openingId) return;
        const handoff = beginHandoff();
        setOpeningId(item.recordingId);
        setError(null);
        try {
            handoff(await (projectId ? recordingCatalogApi.open(item.recordingId, projectId) : recordingCatalogApi.open(item.recordingId)), onOpenRecording);
        } catch (err) {
            setError(err instanceof Error ? err.message : domainText("Unable to open recording."));
        } finally {
            setOpeningId(null);
        }
    };

    return (
        <SectionCard title={domainText("Start another recording")} sx={{ height: "100%" }}>
            <Stack spacing={1} sx={{ minHeight: 0, flex: 1 }}>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
                    {onTrySample && (
                        <Button
                            variant="contained"
                            size="small"
                            onClick={onTrySample}
                            disabled={busy || openingId !== null}
                        >
                            Try the sample
                        </Button>
                    )}
                    {onExploreStageForensics && (
                        <Button variant="outlined" size="small"
                            onClick={onExploreStageForensics} disabled={busy || openingId !== null}
                        >
                            Explore Stage Forensics
                        </Button>
                    )}
                    {onExploreFracTreatment && (
                        <Button variant="outlined" size="small"
                            onClick={onExploreFracTreatment} disabled={busy || openingId !== null}
                        >
                            Explore Advanced Frac Treatment
                        </Button>
                    )}
                    <Button
                        component="label"
                        variant="outlined"
                        size="small"
                        startIcon={<UploadFileIcon />}
                        disabled={busy || openingId !== null}
                    >
                        {busy ? "Opening..." : "Open CSV"}
                        <input
                            type="file"
                            accept=".csv,text/csv"
                            hidden
                            onChange={(event) => {
                                const selected = event.target.files?.[0];
                                event.target.value = "";
                                if (selected) onQuickOpenFile(selected);
                            }}
                        />
                    </Button>
                    <Button
                        variant="text"
                        size="small"
                        onClick={onImport}
                        disabled={busy || openingId !== null}
                    >
                        Import options
                    </Button>
                </Stack>
                {error && <Alert severity="error">{error}</Alert>}
                {loading ? (
                    <Box sx={{ display: "flex", justifyContent: "center", py: 2 }}>
                        <CircularProgress size={22} />
                    </Box>
                ) : items.length === 0 ? (
                    <Typography variant="caption" color="text.secondary">{domainText("No recordings imported yet.")}</Typography>
                ) : (
                    <List
                        disablePadding
                        sx={{ flex: 1, minHeight: 0, overflow: "auto" }}
                    >
                        {items.map((item) => {
                            const current = item.recordingId === currentRecordingId;
                            return (
                                <ListItemButton
                                    key={item.recordingId}
                                    selected={current}
                                    disabled={busy || (openingId !== null && openingId !== item.recordingId)}
                                    onClick={() => void openItem(item)}
                                    sx={{ px: 1, py: 0.5, borderRadius: 1 }}
                                >
                                    <ListItemText
                                        primary={item.name}
                                        secondary={current
                                            ? "Open now"
                                            : `${item.sampleCount.toLocaleString()} samples`}
                                        slotProps={{
                                            primary: { noWrap: true, variant: "body2" },
                                            secondary: { noWrap: true, variant: "caption" },
                                        }}
                                    />
                                    {openingId === item.recordingId && <CircularProgress size={16} />}
                                </ListItemButton>
                            );
                        })}
                    </List>
                )}
            </Stack>
        </SectionCard>
    );
}

function MetricTile({ label, value }: { label: string; value: string }) {
    return (
        <Card variant="outlined" sx={{ minWidth: 0 }}>
            <CardContent sx={{ py: 1, px: 1.25, "&:last-child": { pb: 1 } }}>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
                    {label}
                </Typography>
                <Typography
                    variant="body2"
                    sx={{ fontWeight: 700, lineHeight: 1.2 }}
                    noWrap
                    title={value}
                >
                    {value}
                </Typography>
            </CardContent>
        </Card>
    );
}

function SectionCard({
    title,
    children,
    action,
    sx,
}: {
    title: string;
    children: ReactNode;
    action?: ReactNode;
    sx?: object;
}) {
    return (
        <Card
            variant="outlined"
            sx={{
                minHeight: 0,
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                ...sx,
            }}
        >
            <CardContent
                sx={{
                    py: 1.25,
                    px: 1.5,
                    flex: 1,
                    minHeight: 0,
                    display: "flex",
                    flexDirection: "column",
                    "&:last-child": { pb: 1.25 },
                }}
            >
                <Box
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 0.5,
                        mb: 0.75,
                        flexShrink: 0,
                    }}
                >
                    <Typography variant="caption" sx={{ fontWeight: 700, textTransform: "uppercase" }}>
                        {title}
                    </Typography>
                    {action}
                </Box>
                <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
                    {children}
                </Box>
            </CardContent>
        </Card>
    );
}
