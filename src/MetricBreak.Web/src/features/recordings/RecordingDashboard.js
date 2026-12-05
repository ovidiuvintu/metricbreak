import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, FormControl, FormHelperText, InputLabel, MenuItem, Select, Snackbar, Stack, Tab, Tabs, TextField, Typography, } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import RefreshIcon from "@mui/icons-material/Refresh";
import AddIcon from "@mui/icons-material/Add";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import { assignChartSeriesColors } from "../../theme/chartTheme";
import { ChannelSelectionPanel } from "./ChannelSelectionPanel";
import { ChannelList } from "./ChannelList";
import { RecordingWorkspace } from "./RecordingWorkspace";
import { RecordingChart, } from "./RecordingChart";
import { CsvOpenWizard } from "./CsvOpenWizard";
import { ReplayControls } from "./ReplayControls";
import { BreakpointPanel } from "./BreakpointPanel";
import { RecordingTimelinePanel } from "./RecordingTimelinePanel";
import { recordingTimelineApi } from "./recordingTimelineApi";
import { BreakpointDialog } from "./BreakpointDialog";
import { CompositeBreakpointDialog } from "./CompositeBreakpointDialog";
import { InvestigationPanel } from "../investigations/InvestigationPanel";
import { InvestigationsResumeList } from "../investigations/InvestigationsResumeList";
import { InvestigationsHomePanel } from "../investigations/InvestigationsHomePanel";
import { saveInvestigationSelection } from "../investigations/investigationSelectionStorage";
import { useActiveInvestigationBookmarks } from "../investigations/useActiveInvestigationBookmarks";
import { buildBookmarkTransaction, createDraftBookmark, hasPendingBookmarkChanges, isDraftBookmarkId, mergeVisibleBookmarks, snapshotBreakpoints, suggestedInvestigationName, } from "../investigations/investigationDraft";
import { RecordingDebuggerDashboard } from "../dashboard/RecordingDebuggerDashboard";
import { RecordingsCatalogPanel } from "./RecordingsCatalogPanel";
import { TriageCatalogPanel } from "../triage/TriageCatalogPanel";
import { AppSettingsPanel } from "../../app/AppSettingsPanel";
import { ProjectDashboard } from "../projects/ProjectDashboard";
import { projectApi } from "../projects/projectApi";
import { FirstInvestigationGuide } from "./FirstInvestigationGuide";
import { FIRST_INVESTIGATION_FILE, FIRST_INVESTIGATION_URL, firstInvestigationStep, } from "./firstInvestigation";
import { AnalysisPanel } from "../analysis/AnalysisPanel";
import { formatOpenInvestigationError } from "../investigations/formatOpenInvestigationError";
import { ApiError } from "../../shared/api/httpClient";
import { clearLastInvestigation, loadLastInvestigation } from "../investigations/investigationResumeStorage";
import { resolveSavedChannelIds } from "../investigations/resolveSavedChannelIds";
import { useWorkspace } from "../../workspace/WorkspaceProvider";
import { saveResumeSequence, getResumeSequence } from "../dashboard/replayResumeStorage";
import { axisPinsFromLegacyRightAxis, } from "./chartAxisAssignment";
import { isCsvFile, recordingApi } from "./recordingApi";
import { investigationApi } from "../investigations/investigationApi";
import { analysisApi } from "../analysis/analysisApi";
import { replayApi } from "./replayApi";
import { breakpointApi, } from "./breakpointApi";
function errorMessage(error, fallback) {
    return error instanceof Error ? error.message : fallback;
}
const SLIDING_WINDOW_STORAGE_KEY = "metricbreak-sliding-window";
const NEW_PROJECT_DESTINATION = "__new_project__";
const DRAFT_INVESTIGATION_LABEL = "Draft investigation";
function readSlidingWindowEnabled() {
    try {
        return localStorage.getItem(SLIDING_WINDOW_STORAGE_KEY) !== "false";
    }
    catch {
        return true;
    }
}
export function RecordingDashboard({ section, onSelectSection, deepLinkInvestigation = null, onDeepLinkHandled, onInvestigationOpened, themeMode = "light", onToggleTheme, }) {
    const [slidingWindow, setSlidingWindow] = useState(readSlidingWindowEnabled);
    const updateSlidingWindow = (enabled) => {
        setSlidingWindow(enabled);
        try {
            localStorage.setItem(SLIDING_WINDOW_STORAGE_KEY, String(enabled));
        }
        catch {
            // Keep the choice for this session when storage is unavailable.
        }
    };
    const { context, activeProject, investigationRequest, setRecordingSession, setActiveInvestigation, setActiveProject, clearInvestigation, refreshProjectInvestigations, registerSaveRecordingAsProject, } = useWorkspace();
    const [session, setSession] = useState(null);
    const [channels, setChannels] = useState([]);
    const [selectedChannelIds, setSelectedChannelIds] = useState([]);
    const [axisPins, setAxisPins] = useState({});
    const [effectiveRightAxisIds, setEffectiveRightAxisIds] = useState([]);
    const [seriesColors, setSeriesColors] = useState({});
    const theme = useTheme();
    const plottedSeriesColors = useMemo(() => {
        const right = new Set(effectiveRightAxisIds);
        const inputs = channels
            .map((channel, channelIndex) => ({ channel, channelIndex }))
            .filter(({ channel }) => selectedChannelIds.includes(channel.channelId))
            .map(({ channel, channelIndex }) => ({
            channelId: channel.channelId,
            channelName: channel.name,
            channelIndex,
            yAxisIndex: (right.has(channel.channelId) ? 1 : 0),
        }));
        return Object.fromEntries(assignChartSeriesColors(theme.palette.mode, inputs, right.size > 0));
    }, [channels, selectedChannelIds, effectiveRightAxisIds, theme.palette.mode]);
    const valueSeriesColors = { ...plottedSeriesColors, ...seriesColors };
    const setAxisPin = (channelId, pin) => {
        setAxisPins((previous) => ({
            ...previous,
            [channelId]: pin,
        }));
    };
    const clearAxisPin = (channelId) => {
        setAxisPins((previous) => {
            const next = { ...previous };
            delete next[channelId];
            return next;
        });
    };
    const handleAxisPinChange = (channelId, pin) => {
        if (pin === "auto") {
            clearAxisPin(channelId);
            return;
        }
        setAxisPin(channelId, pin);
    };
    const clearAllAxisPins = () => setAxisPins({});
    const handleChannelSelectionChange = (ids) => {
        setSelectedChannelIds(ids);
        setAxisPins((previous) => {
            const next = { ...previous };
            for (const channelId of Object.keys(next)) {
                if (!ids.includes(channelId))
                    delete next[channelId];
            }
            return next;
        });
    };
    const [breakpoints, setBreakpoints] = useState([]);
    const [compositeBreakpoints, setCompositeBreakpoints] = useState([]);
    const [breakpointCoverage, setBreakpointCoverage] = useState([]);
    const [inspectorTab, setInspectorTab] = useState(0);
    const [recordingTimeline, setRecordingTimeline] = useState(null);
    const [timelineLoading, setTimelineLoading] = useState(false);
    const [previousSampleResult, setPreviousSampleResult] = useState(null);
    // Samples already shown, keyed by session and sequence. Stepping reuses the
    // sample that was just on screen, so the Values list does not drop its
    // comparison and redraw a frame later.
    const seenSamplesRef = useRef(new Map());
    const seenSessionRef = useRef(null);
    const [loading, setLoading] = useState(false);
    const [seeking, setSeeking] = useState(false);
    const [playbackState, setPlaybackState] = useState("stopped");
    // The chart cursor stays hidden until the user starts replay on this file.
    const [replayCursorVisible, setReplayCursorVisible] = useState(false);
    const [playbackBusy, setPlaybackBusy] = useState(false);
    const playbackEpochRef = useRef(0);
    const playbackTimerRef = useRef(null);
    const playbackBusyRef = useRef(false);
    const playbackRunningRef = useRef(false);
    const playbackStateRef = useRef("stopped");
    const playbackSessionRef = useRef(null);
    const scrubRef = useRef(null);
    const [breakpointBusy, setBreakpointBusy] = useState(false);
    const [loadError, setLoadError] = useState(null);
    const [breakpointError, setBreakpointError] = useState(null);
    const [importSuccess, setImportSuccess] = useState(null);
    const [wizardOpen, setWizardOpen] = useState(false);
    const [wizardFile, setWizardFile] = useState(null);
    const [wizardConfirmTimestamp, setWizardConfirmTimestamp] = useState(false);
    const [wizardSessionId, setWizardSessionId] = useState(null);
    const pendingWizardRef = useRef(null);
    const requestCsvWizardRef = useRef(() => { });
    const [saveInvestigationOpen, setSaveInvestigationOpen] = useState(false);
    const [saveInvestigationBusy, setSaveInvestigationBusy] = useState(false);
    const [saveInvestigationError, setSaveInvestigationError] = useState(null);
    const [saveInvestigationName, setSaveInvestigationName] = useState("");
    const [saveInvestigationDescription, setSaveInvestigationDescription] = useState("");
    const [saveInvestigationProjectId, setSaveInvestigationProjectId] = useState("");
    const [saveInvestigationProjects, setSaveInvestigationProjects] = useState([]);
    const [saveNewProjectName, setSaveNewProjectName] = useState("");
    const [saveNewProjectRoot, setSaveNewProjectRoot] = useState("");
    const [firstInvestigationGuide, setFirstInvestigationGuide] = useState(false);
    const [guideInspectedChange, setGuideInspectedChange] = useState(false);
    const [sampleRecordingBusy, setSampleRecordingBusy] = useState(false);
    const [draftMode, setDraftMode] = useState(false);
    const [draftBookmarks, setDraftBookmarks] = useState([]);
    const [bookmarkEdits, setBookmarkEdits] = useState({});
    const [deletedBookmarkIds, setDeletedBookmarkIds] = useState([]);
    const [investigationNotes, setInvestigationNotes] = useState("");
    const [savedProjectId, setSavedProjectId] = useState(null);
    const savedNotesRef = useRef("");
    const breakpointBaselineRef = useRef(null);
    const persistedInvestigationIdRef = useRef(null);
    const bookmarkHitSampleRef = useRef(null);
    const continueAfterSaveRef = useRef(false);
    const [breakpointDialogOpen, setBreakpointDialogOpen] = useState(false);
    const [breakpointDraft, setBreakpointDraft] = useState(null);
    const [focusedBreakpointId, setFocusedBreakpointId] = useState(null);
    const [bookmarkRevision, setBookmarkRevision] = useState(0);
    const [investigationSetupHint, setInvestigationSetupHint] = useState(null);
    const [bookmarkSnackOpen, setBookmarkSnackOpen] = useState(false);
    const [bookmarkSnackMessage, setBookmarkSnackMessage] = useState("");
    const [bookmarkSnackPrompt, setBookmarkSnackPrompt] = useState(false);
    const [viewportFocusRequestId, setViewportFocusRequestId] = useState(0);
    const [viewportFocusSequence, setViewportFocusSequence] = useState(null);
    const [restoreChartViewportRequestId, setRestoreChartViewportRequestId] = useState(0);
    const [restoreChartViewport, setRestoreChartViewport] = useState(null);
    const chartViewportReaderRef = useRef(null);
    const investigationUiBaselineRef = useRef(null);
    const snapshotInvestigationUiState = (uiState) => JSON.stringify({
        selectedChannelIds: uiState.selectedChannelIds ?? [],
        rightAxisChannelIds: uiState.rightAxisChannelIds ?? [],
        axisPins: uiState.axisPins ?? {},
        chartViewport: uiState.chartViewport ?? null,
    });
    const [breakpointHitsRefreshKey, setBreakpointHitsRefreshKey] = useState(0);
    const [breakpointHit, setBreakpointHit] = useState(null);
    const [compositeDialogOpen, setCompositeDialogOpen] = useState(false);
    const [channelExtents, setChannelExtents] = useState({});
    const channelExtentsSessionRef = useRef(null);
    const channelsRef = useRef([]);
    channelsRef.current = channels;
    const loadedSessionIdRef = useRef(null);
    const activeSessionIdRef = useRef(null);
    const loadVersionRef = useRef(0);
    const seekInProgressRef = useRef(false);
    const breakpointInProgressRef = useRef(false);
    // Cancels scheduled work and prevents older responses from publishing state.
    // Backend generation tokens independently reject stale advances.
    const cancelLocalPlayback = () => {
        console.trace("PLAYBACK TIMER CANCELLED", {
            timer: playbackTimerRef.current,
            epoch: playbackEpochRef.current,
            running: playbackRunningRef.current,
        });
        ++playbackEpochRef.current;
        playbackRunningRef.current = false;
        if (playbackTimerRef.current !== null) {
            clearTimeout(playbackTimerRef.current);
            playbackTimerRef.current = null;
        }
    };
    useEffect(() => () => {
        ++playbackEpochRef.current;
        if (playbackTimerRef.current !== null) {
            clearTimeout(playbackTimerRef.current);
        }
    }, []);
    const seenInvestigationRequestRef = useRef(0);
    const [trackedProjectId, setTrackedProjectId] = useState(context.projectId ?? null);
    const [sessionDropTick, setSessionDropTick] = useState(0);
    const activeProjectId = context.projectId ?? null;
    if (trackedProjectId !== activeProjectId) {
        setTrackedProjectId(activeProjectId);
        const localSessionId = session?.sessionId;
        if (localSessionId && context.sessionId !== localSessionId) {
            setSessionDropTick((tick) => tick + 1);
            setPlaybackState("stopped");
            setSession(null);
            setChannels([]);
            setSelectedChannelIds([]);
            setBreakpoints([]);
            setCompositeBreakpoints([]);
            setAxisPins({});
            setEffectiveRightAxisIds([]);
            setWizardOpen(false);
            setLoadError(null);
        }
    }
    useEffect(() => {
        if (sessionDropTick === 0)
            return;
        cancelLocalPlayback();
        playbackSessionRef.current = null;
        playbackStateRef.current = "stopped";
        loadVersionRef.current += 1;
        loadedSessionIdRef.current = null;
        activeSessionIdRef.current = null;
    }, [sessionDropTick]);
    // Fetch the immediately preceding *recorded* sample only when inspecting Values.
    // A cancellation flag prevents older seeks from publishing stale comparisons.
    const watchSessionId = session?.sessionId;
    const watchSequence = session?.currentSample?.sequence;
    const watchSample = session?.currentSample ?? null;
    if (seenSessionRef.current !== (watchSessionId ?? null)) {
        seenSamplesRef.current.clear();
        seenSessionRef.current = watchSessionId ?? null;
    }
    const rememberSample = (sample) => {
        if (!watchSessionId || !sample)
            return;
        const cache = seenSamplesRef.current;
        const key = `${watchSessionId}:${sample.sequence}`;
        cache.delete(key);
        cache.set(key, sample);
        while (cache.size > 64) {
            const oldest = cache.keys().next().value;
            if (oldest === undefined)
                break;
            cache.delete(oldest);
        }
    };
    rememberSample(watchSample);
    if (previousSampleResult && previousSampleResult.sessionId === watchSessionId) {
        rememberSample(previousSampleResult.sample);
    }
    const cachedPrevious = watchSessionId && watchSequence != null && watchSequence > 0
        ? seenSamplesRef.current.get(`${watchSessionId}:${watchSequence - 1}`) ?? null
        : null;
    useEffect(() => {
        if (inspectorTab !== 2 || !watchSessionId || watchSequence == null || watchSequence <= 0) {
            return;
        }
        if (seenSamplesRef.current.has(`${watchSessionId}:${watchSequence - 1}`)) {
            return;
        }
        let cancelled = false;
        void recordingApi.getSamples(watchSessionId, watchSequence - 1, 1)
            .then((response) => {
            if (cancelled)
                return;
            const preceding = response.samples.find((item) => item.sequence === watchSequence - 1);
            if (preceding) {
                setPreviousSampleResult({
                    sessionId: watchSessionId,
                    currentSequence: watchSequence,
                    sample: preceding,
                });
            }
        })
            .catch((error) => {
            // No comparison is displayed when the preceding sample cannot be retrieved.
            if (!cancelled)
                console.warn("Unable to load previous watch sample:", error);
        });
        return () => { cancelled = true; };
    }, [inspectorTab, watchSessionId, watchSequence]);
    useEffect(() => {
        if (!session?.recordingId || session.currentSample == null)
            return;
        saveResumeSequence(session.recordingId, session.currentSample.sequence);
    }, [session?.recordingId, session?.currentSample?.sequence]);
    const breakpointCoverageKey = [
        breakpoints.map(item => item.breakpointId).join(","),
        compositeBreakpoints.map(item => item.breakpointId).join(","),
    ].join("|");
    useEffect(() => {
        const sessionId = session?.sessionId;
        if (!sessionId || breakpointCoverageKey === "|") {
            setBreakpointCoverage([]);
            return;
        }
        let cancelled = false;
        void breakpointApi.coverage(sessionId)
            .then(response => {
            if (!cancelled)
                setBreakpointCoverage(response.coverages ?? []);
        })
            .catch(() => {
            if (!cancelled)
                setBreakpointCoverage([]);
        });
        return () => {
            cancelled = true;
        };
    }, [session?.sessionId, breakpointCoverageKey]);
    const fetchedPreviousSample = previousSampleResult != null &&
        previousSampleResult.sessionId === watchSessionId &&
        previousSampleResult.currentSequence === watchSequence &&
        previousSampleResult.sample.sequence + 1 === watchSequence
        ? previousSampleResult.sample
        : null;
    const previousWatchSample = cachedPrevious ?? fetchedPreviousSample;
    useEffect(() => {
        const sessionId = session?.sessionId;
        if (!sessionId) {
            setRecordingTimeline(null);
            return;
        }
        let cancelled = false;
        setTimelineLoading(true);
        void recordingTimelineApi
            .getForSession(sessionId)
            .then((timeline) => {
            if (!cancelled) {
                setRecordingTimeline(timeline);
            }
        })
            .catch(() => {
            if (!cancelled) {
                setRecordingTimeline({ events: [], stages: [] });
            }
        })
            .finally(() => {
            if (!cancelled) {
                setTimelineLoading(false);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [session?.sessionId]);
    useEffect(() => {
        channelExtentsSessionRef.current = null;
        setChannelExtents({});
    }, [session?.sessionId]);
    useEffect(() => {
        if (!breakpointDialogOpen && !compositeDialogOpen)
            return;
        const sessionId = session?.sessionId;
        const sampleCount = session?.sampleCount ?? 0;
        if (!sessionId || sampleCount < 1)
            return;
        if (channelExtentsSessionRef.current === sessionId)
            return;
        channelExtentsSessionRef.current = sessionId;
        let cancelled = false;
        let settled = false;
        void analysisApi.getWindow(sessionId, 0, sampleCount - 1)
            .then((analysis) => {
            if (cancelled)
                return;
            settled = true;
            const extents = {};
            for (const channel of analysis.channels) {
                if (channel.minimum == null || channel.maximum == null)
                    continue;
                if (!Number.isFinite(channel.minimum) || !Number.isFinite(channel.maximum))
                    continue;
                extents[channel.channelId] = {
                    minimum: channel.minimum,
                    maximum: channel.maximum,
                };
            }
            setChannelExtents(extents);
        })
            .catch(() => {
            if (cancelled)
                return;
            settled = true;
            setChannelExtents({});
        });
        return () => {
            cancelled = true;
            if (!settled && channelExtentsSessionRef.current === sessionId) {
                channelExtentsSessionRef.current = null;
            }
        };
    }, [
        breakpointDialogOpen,
        compositeDialogOpen,
        session?.sessionId,
        session?.sampleCount,
    ]);
    // --------------------------------------------------
    // Recording loading
    // --------------------------------------------------
    const loadRecording = async (sessionId, options) => {
        cancelLocalPlayback();
        playbackSessionRef.current = null;
        playbackStateRef.current = "stopped";
        setPlaybackState("stopped");
        if (sessionId !== loadedSessionIdRef.current) {
            setReplayCursorVisible(false);
        }
        const version = ++loadVersionRef.current;
        setLoading(true);
        setLoadError(null);
        setBreakpointError(null);
        try {
            const [loadedSession, loadedChannels, loadedBreakpoints] = await Promise.all([
                recordingApi.getSession(sessionId),
                recordingApi.getChannels(sessionId),
                breakpointApi.list(sessionId),
            ]);
            if (version !== loadVersionRef.current) {
                return null;
            }
            const isSameSession = loadedSessionIdRef.current === loadedSession.sessionId;
            activeSessionIdRef.current = loadedSession.sessionId;
            setSession(loadedSession);
            setRecordingSession(loadedSession.sessionId, loadedSession.recordingId, loadedSession.recordingName);
            if (!isSameSession) {
                clearInvestigation();
                setDraftMode(false);
                setDraftBookmarks([]);
                setBookmarkEdits({});
                setDeletedBookmarkIds([]);
                setInvestigationNotes("");
                setSavedProjectId(null);
                savedNotesRef.current = "";
                breakpointBaselineRef.current = snapshotBreakpoints(loadedBreakpoints.breakpoints, loadedBreakpoints.compositeBreakpoints ?? []);
                persistedInvestigationIdRef.current = null;
                continueAfterSaveRef.current = false;
            }
            setChannels(loadedChannels);
            setBreakpoints(loadedBreakpoints.breakpoints);
            setCompositeBreakpoints(loadedBreakpoints.compositeBreakpoints ?? []);
            setBreakpointHitsRefreshKey((value) => value + 1);
            setSelectedChannelIds((current) => {
                if (!isSameSession) {
                    if (options?.selectChannels === "none")
                        return [];
                    return loadedChannels
                        .slice(0, 3)
                        .map((channel) => channel.channelId);
                }
                const availableIds = new Set(loadedChannels.map((channel) => channel.channelId));
                return current.filter((id) => availableIds.has(id));
            });
            if (!isSameSession) {
                setInspectorTab(0);
                setBreakpointDialogOpen(false);
                setCompositeDialogOpen(false);
                setAxisPins({});
                setEffectiveRightAxisIds([]);
            }
            loadedSessionIdRef.current = loadedSession.sessionId;
            if (!isSameSession && options?.resumeCursor !== false) {
                const resumeSequence = getResumeSequence(loadedSession.recordingId);
                if (resumeSequence !== null &&
                    resumeSequence >= 0 &&
                    resumeSequence < loadedSession.sampleCount &&
                    resumeSequence !== loadedSession.currentSample.sequence) {
                    const seekResult = await replayApi.seek(loadedSession.sessionId, resumeSequence);
                    if (version === loadVersionRef.current) {
                        setSession(seekResult.session);
                    }
                }
            }
            if (!isSameSession) {
                setBreakpointHit(null);
            }
            console.debug("Recording loaded:", {
                sessionId: loadedSession.sessionId,
                sampleCount: loadedSession.sampleCount,
                channelCount: loadedChannels.length,
                breakpointCount: loadedBreakpoints.breakpoints.length +
                    (loadedBreakpoints.compositeBreakpoints?.length ?? 0),
            });
            return loadedChannels;
        }
        catch (error) {
            if (version === loadVersionRef.current) {
                setLoadError(errorMessage(error, "Unable to load recording."));
            }
            return null;
        }
        finally {
            if (version === loadVersionRef.current) {
                setLoading(false);
            }
        }
    };
    const [sessionNavDiscardOpen, setSessionNavDiscardOpen] = useState(false);
    const pendingSessionNavRef = useRef(null);
    const executeImportSuccess = async (result, destination = "dashboard", options) => {
        setImportSuccess(null);
        const loaded = await loadRecording(result.sessionId, {
            resumeCursor: options?.initialSequence == null,
        });
        if (loaded) {
            if (options?.initialSequence != null) {
                const seeked = await replayApi.seek(result.sessionId, options.initialSequence);
                setSession(seeked.session);
            }
            setImportSuccess("Recording imported successfully.");
            onSelectSection(destination);
        }
    };
    const runSessionNavigation = async (action) => {
        if (action.kind === "open") {
            await executeOpenInvestigation(action.investigationId, action.projectId);
            return;
        }
        await executeImportSuccess(action.result, action.destination ?? "dashboard", { initialSequence: action.initialSequence ?? null });
    };
    const requestSessionNavigation = (action) => {
        if (hasUnsavedInvestigationWork()) {
            pendingSessionNavRef.current = action;
            setSessionNavDiscardOpen(true);
            return;
        }
        void runSessionNavigation(action);
    };
    const handleImportSuccess = (result) => {
        requestSessionNavigation({ kind: "import", result });
    };
    const handleTriageOpen = (result, initialSequence) => {
        requestSessionNavigation({
            kind: "import",
            result,
            destination: "recordings",
            initialSequence,
        });
    };
    const handleRefresh = async () => {
        if (!session ||
            loading ||
            seeking ||
            breakpointInProgressRef.current) {
            return;
        }
        await loadRecording(session.sessionId);
    };
    // --------------------------------------------------
    // Replay operations
    // --------------------------------------------------
    const executeReplay = async (operation, fallbackError) => {
        if (!session ||
            seekInProgressRef.current ||
            breakpointInProgressRef.current ||
            loading) {
            return null;
        }
        const sessionId = session.sessionId;
        seekInProgressRef.current = true;
        setSeeking(true);
        setLoadError(null);
        try {
            const updatedSession = await operation(sessionId);
            setSession((current) => current?.sessionId === sessionId
                ? updatedSession
                : current);
            return updatedSession;
        }
        catch (error) {
            if (activeSessionIdRef.current === sessionId) {
                setLoadError(errorMessage(error, fallbackError));
            }
            return null;
        }
        finally {
            seekInProgressRef.current = false;
            setSeeking(false);
        }
    };
    const handleStepForward = async () => {
        setReplayCursorVisible(true);
        await executeReplay(async (sessionId) => (await replayApi.stepForward(sessionId)).session, "Unable to step forward.");
    };
    const handleStepBackward = async () => {
        setReplayCursorVisible(true);
        await executeReplay(async (sessionId) => (await replayApi.stepBackward(sessionId)).session, "Unable to step backward.");
    };
    const rememberBreakpointStop = (stop) => {
        if (!stop)
            return;
        const hit = stop.hits?.[0];
        const label = (() => {
            if (!hit)
                return null;
            if (hit.operator === "TimelineEvent" || hit.operator === "TimelineStage") {
                const kind = hit.operator === "TimelineStage" ? "Stage" : "Event";
                return `${kind} ${hit.observedText?.trim() || "Any"}`;
            }
            const channelName = channelsRef.current.find((channel) => channel.channelId === hit.channelId)?.name;
            return [channelName, hit.operator, hit.threshold]
                .filter((part) => part !== null && part !== undefined && part !== "")
                .join(" ");
        })();
        setBreakpointHit({
            sequence: stop.sequence,
            breakpointId: hit?.breakpointId ?? null,
            label,
        });
        setInspectorTab(2);
        bookmarkHitSampleRef.current = {
            sequence: stop.sequence,
            timestampNanoseconds: stop.timestampNanoseconds,
        };
        setBookmarkSnackMessage(`Stopped at sample ${stop.sequence.toLocaleString()}`);
        setBookmarkSnackPrompt(true);
        setBookmarkSnackOpen(true);
        setViewportFocusSequence(stop.sequence);
        setViewportFocusRequestId((value) => value + 1);
    };
    const handleReset = () => {
        setBreakpointHit(null);
        return executeReplay(async (sessionId) => (await replayApi.reset(sessionId)).session, "Unable to reset replay.");
    };
    // Chart click-to-seek uses the same playback-aware transaction as dragging.
    // A running recording resumes from the selected sample; a paused or stopped
    // recording stays in its previous playback state.
    const handleSeek = async (sequence) => {
        if (!session || scrubRef.current || seekInProgressRef.current ||
            playbackBusyRef.current || breakpointInProgressRef.current || loading) {
            return;
        }
        setReplayCursorVisible(true);
        handleScrubStart();
        await handleScrubEnd(sequence);
    };
    const handleContinue = async () => {
        setReplayCursorVisible(true);
        await executeReplay(async (sessionId) => {
            const response = await replayApi.continue(sessionId);
            if (!response.executed) {
                console.debug("Continue did not execute: no active breakpoints.");
            }
            else if (response.hitBreakpoint) {
                rememberBreakpointStop(response.stop);
                console.debug("Replay stopped at breakpoint:", response.stop);
            }
            else if (response.reachedEndOfRecording) {
                console.debug("Replay reached end of recording.");
            }
            return response.session;
        }, "Unable to continue replay.");
    };
    const handleChangeNavigation = async (channelId, direction) => {
        setReplayCursorVisible(true);
        await executeReplay(async (sessionId) => {
            const response = direction === "next"
                ? await replayApi.nextChange(sessionId, channelId)
                : await replayApi.previousChange(sessionId, channelId);
            if (!response.foundChange) {
                console.debug(`No ${direction} transition found for channel ${channelId}.`);
            }
            return response.session;
        }, `Unable to navigate to ${direction} change.`);
    };
    // --------------------------------------------------
    // Continuous playback (forward, 1x recorded time)
    // --------------------------------------------------
    const handlePlay = async (resumeSession) => {
        const targetSession = resumeSession ?? session;
        if (!targetSession || playbackRunningRef.current || playbackBusyRef.current ||
            seekInProgressRef.current || breakpointInProgressRef.current || loading ||
            targetSession.sampleCount === 0 ||
            (targetSession.currentSample?.sequence ?? 0) >= targetSession.sampleCount - 1) {
            return;
        }
        const sessionId = targetSession.sessionId;
        const epoch = ++playbackEpochRef.current;
        playbackBusyRef.current = true;
        setPlaybackBusy(true);
        setLoadError(null);
        try {
            const { generation } = await replayApi.startPlayback(sessionId);
            if (epoch !== playbackEpochRef.current ||
                activeSessionIdRef.current !== sessionId)
                return;
            playbackSessionRef.current = sessionId;
            playbackRunningRef.current = true;
            playbackStateRef.current = "playing";
            setPlaybackState("playing");
            setReplayCursorVisible(true);
            // V2: schedule against an absolute recorded-time clock. Network and
            // rendering latency do not accumulate into the replay timeline.
            // The backend evaluates every intermediate sample for breakpoints.
            const maxBatch = 64;
            const fetchSize = 256;
            const minimumUiIntervalMs = 16;
            const clockStartMs = performance.now();
            let recordingStartNs = null;
            let cache = new Map();
            let cacheStart = -1;
            let cacheEnd = -1;
            const timestampAt = async (sequence) => {
                if (sequence < cacheStart || sequence >= cacheEnd || !cache.has(sequence)) {
                    const start = Math.max(0, sequence - 1);
                    const result = await recordingApi.getSamples(sessionId, start, fetchSize);
                    if (epoch !== playbackEpochRef.current)
                        throw new Error("Playback cancelled.");
                    cache = new Map(result.samples.map(sample => [
                        sample.sequence, BigInt(sample.timestampNanoseconds),
                    ]));
                    cacheStart = start;
                    cacheEnd = start + fetchSize;
                }
                const timestamp = cache.get(sequence);
                if (timestamp === undefined)
                    throw new Error(`Recorded sample ${sequence} was not found.`);
                return timestamp;
            };
            const advance = async (current) => {
                console.log("PLAYBACK TICK", {
                    epoch,
                    currentEpoch: playbackEpochRef.current,
                    sequence: current.currentSample?.sequence,
                    running: playbackRunningRef.current,
                });
                if (epoch !== playbackEpochRef.current)
                    return;
                try {
                    const sequence = current.currentSample?.sequence ?? 0;
                    if (recordingStartNs === null) {
                        recordingStartNs = await timestampAt(sequence);
                    }
                    if (epoch !== playbackEpochRef.current)
                        return;
                    // Compare relative nanoseconds using BigInt to avoid precision loss
                    // for absolute timestamps. Milliseconds are sufficient for timers.
                    const elapsedMs = performance.now() - clockStartMs;
                    const dueNs = recordingStartNs + BigInt(Math.floor(elapsedMs * 1_000_000));
                    let count = 0;
                    let nextTimestamp = null;
                    const lastSequence = current.sampleCount - 1;
                    while (count < maxBatch && sequence + count < lastSequence) {
                        const timestamp = await timestampAt(sequence + count + 1);
                        if (epoch !== playbackEpochRef.current)
                            return;
                        if (timestamp > dueNs) {
                            nextTimestamp = timestamp;
                            break;
                        }
                        count++;
                    }
                    if (count === 0) {
                        console.log("PLAYBACK SCHEDULER", {
                            sequence,
                            elapsedMs,
                            recordingStartNs: recordingStartNs.toString(),
                            dueNs: dueNs.toString(),
                            nextTimestamp: nextTimestamp?.toString(),
                            count,
                            delaySeconds: nextTimestamp !== null
                                ? Number((nextTimestamp - dueNs) / 1000000n) / 1000
                                : null,
                        });
                        if (sequence >= lastSequence) {
                            playbackRunningRef.current = false;
                            playbackStateRef.current = "stopped";
                            setPlaybackState("stopped");
                            return;
                        }
                        if (nextTimestamp === null)
                            nextTimestamp = await timestampAt(sequence + 1);
                        if (epoch !== playbackEpochRef.current)
                            return;
                        const remainingNs = nextTimestamp - dueNs;
                        const delayMs = remainingNs > 0n ? Number(remainingNs / 1000000n) : 0;
                        const scheduledDelay = Math.max(1, Math.min(delayMs, 2_147_483_647));
                        console.log("PLAYBACK TIMER SCHEDULED", {
                            sequence,
                            scheduledDelay
                        });
                        playbackTimerRef.current = setTimeout(() => {
                            console.log("PLAYBACK TIMER FIRED", {
                                sequence,
                                epoch,
                                currentEpoch: playbackEpochRef.current
                            });
                            playbackTimerRef.current = null;
                            void advance(current);
                        }, scheduledDelay);
                        return;
                    }
                    const response = await replayApi.advancePlayback(sessionId, generation, count);
                    if (epoch !== playbackEpochRef.current ||
                        activeSessionIdRef.current !== sessionId)
                        return;
                    setSession(previous => previous?.sessionId === sessionId
                        ? response.session : previous);
                    if (response.hitBreakpoint || response.endOfRecording ||
                        response.samplesAdvanced === 0) {
                        playbackRunningRef.current = false;
                        playbackStateRef.current = response.hitBreakpoint ? "paused" : "stopped";
                        setPlaybackState(playbackStateRef.current);
                        if (response.hitBreakpoint) {
                            rememberBreakpointStop(response.stop);
                            console.debug("Playback stopped at breakpoint:", response.stop);
                        }
                        return;
                    }
                    // Keep rendering responsive even when catching up on dense data.
                    playbackTimerRef.current = setTimeout(() => {
                        playbackTimerRef.current = null;
                        void advance(response.session);
                    }, minimumUiIntervalMs);
                }
                catch (error) {
                    if (epoch !== playbackEpochRef.current)
                        return;
                    cancelLocalPlayback();
                    playbackStateRef.current = "paused";
                    setPlaybackState("paused");
                    setLoadError(errorMessage(error, "Unable to advance playback."));
                }
            };
            void advance(targetSession);
        }
        catch (error) {
            if (epoch === playbackEpochRef.current) {
                playbackStateRef.current = "stopped";
                setPlaybackState("stopped");
                setLoadError(errorMessage(error, "Unable to start playback."));
            }
        }
        finally {
            playbackBusyRef.current = false;
            setPlaybackBusy(false);
        }
    };
    const handlePause = async () => {
        if (!session || !playbackRunningRef.current || playbackBusyRef.current)
            return;
        const sessionId = session.sessionId;
        cancelLocalPlayback();
        playbackBusyRef.current = true;
        setPlaybackBusy(true);
        try {
            const updated = await replayApi.pausePlayback(sessionId);
            if (activeSessionIdRef.current === sessionId) {
                setSession(updated);
                playbackStateRef.current = "paused";
                setPlaybackState("paused");
            }
        }
        catch (error) {
            if (activeSessionIdRef.current === sessionId)
                setLoadError(errorMessage(error, "Unable to pause playback."));
        }
        finally {
            playbackBusyRef.current = false;
            setPlaybackBusy(false);
        }
    };
    const handleStop = async () => {
        if (!session || playbackBusyRef.current)
            return;
        const sessionId = session.sessionId;
        cancelLocalPlayback();
        playbackBusyRef.current = true;
        setPlaybackBusy(true);
        try {
            const updated = await replayApi.stopPlayback(sessionId);
            if (activeSessionIdRef.current === sessionId) {
                setSession(updated);
                playbackStateRef.current = "stopped";
                setPlaybackState("stopped");
            }
        }
        catch (error) {
            if (activeSessionIdRef.current === sessionId)
                setLoadError(errorMessage(error, "Unable to stop playback."));
        }
        finally {
            playbackBusyRef.current = false;
            setPlaybackBusy(false);
        }
    };
    // Scrubbing is a transaction: cancel local scheduling, invalidate the old
    // backend generation, seek once on release, then resume only if playing.
    const handleScrubStart = () => {
        if (!session || scrubRef.current)
            return;
        const sessionId = session.sessionId;
        const wasPlaying = playbackRunningRef.current;
        cancelLocalPlayback();
        if (wasPlaying) {
            playbackStateRef.current = "paused";
            setPlaybackState("paused");
        }
        // The backend pause is serialized before seek, even if release is immediate.
        const pause = wasPlaying
            ? replayApi.pausePlayback(sessionId).then(() => undefined)
            : Promise.resolve();
        scrubRef.current = { sessionId, wasPlaying, pause };
    };
    const handleScrubEnd = async (sequence) => {
        const scrub = scrubRef.current;
        if (!scrub)
            return;
        scrubRef.current = null;
        let resumed = false;
        playbackBusyRef.current = true;
        seekInProgressRef.current = true;
        setPlaybackBusy(true);
        setSeeking(true);
        try {
            await scrub.pause;
            if (activeSessionIdRef.current !== scrub.sessionId)
                return;
            const result = await replayApi.seek(scrub.sessionId, sequence);
            if (activeSessionIdRef.current !== scrub.sessionId)
                return;
            setSession(result.session);
            // Keep stopped/paused semantics if the recording wasn't playing.
            if (!scrub.wasPlaying)
                return;
            playbackBusyRef.current = false;
            seekInProgressRef.current = false;
            setPlaybackBusy(false);
            setSeeking(false);
            await handlePlay(result.session);
            resumed = true;
        }
        catch (error) {
            if (activeSessionIdRef.current === scrub.sessionId) {
                setLoadError(errorMessage(error, "Unable to scrub recording."));
                playbackStateRef.current = "paused";
                setPlaybackState("paused");
            }
        }
        finally {
            if (!resumed) {
                playbackBusyRef.current = false;
                seekInProgressRef.current = false;
                setPlaybackBusy(false);
                setSeeking(false);
            }
        }
    };
    // --------------------------------------------------
    // Breakpoint operations
    // --------------------------------------------------
    const refreshBreakpoints = async (sessionId) => {
        const response = await breakpointApi.list(sessionId);
        if (activeSessionIdRef.current === sessionId) {
            setBreakpoints(response.breakpoints);
            setBreakpointHitsRefreshKey((value) => value + 1);
            setCompositeBreakpoints(response.compositeBreakpoints ?? []);
        }
    };
    const executeBreakpointMutation = async (mutation) => {
        if (!session ||
            loading ||
            seeking ||
            breakpointInProgressRef.current) {
            return false;
        }
        const sessionId = session.sessionId;
        breakpointInProgressRef.current = true;
        setBreakpointBusy(true);
        setBreakpointError(null);
        try {
            await mutation(sessionId);
            await refreshBreakpoints(sessionId);
            return true;
        }
        catch (error) {
            if (activeSessionIdRef.current === sessionId) {
                setBreakpointError(errorMessage(error, "Breakpoint operation failed."));
            }
            return false;
        }
        finally {
            breakpointInProgressRef.current = false;
            setBreakpointBusy(false);
        }
    };
    const handleRunToBreakpoint = async (breakpointId, direction) => {
        setReplayCursorVisible(true);
        await executeReplay(async (sessionId) => {
            const response = await breakpointApi.runTo(sessionId, breakpointId, direction);
            setFocusedBreakpointId(breakpointId);
            if (response.hitBreakpoint) {
                rememberBreakpointStop(response.stop);
            }
            else {
                setInspectorTab(1);
            }
            if (!response.hitBreakpoint) {
                setBreakpointError(direction === "forward"
                    ? "No later occurrences for this breakpoint."
                    : "No earlier occurrences for this breakpoint.");
            }
            else {
                setBreakpointError(null);
            }
            return response.session;
        }, "Unable to navigate to breakpoint occurrence.");
    };
    const handleOpenBreakpointDialog = (draft) => {
        setBreakpointDraft(draft);
        setBreakpointDialogOpen(true);
        setInspectorTab(1);
    };
    const handleCreateBreakpoint = async (request, options) => {
        let createdBreakpointId = null;
        const succeeded = await executeBreakpointMutation(async (sessionId) => {
            const created = await breakpointApi.create(sessionId, request);
            createdBreakpointId = created.breakpointId;
        });
        if (succeeded) {
            setBreakpointDialogOpen(false);
            setBreakpointDraft(null);
            setInspectorTab(1);
            if (createdBreakpointId) {
                setFocusedBreakpointId(createdBreakpointId);
                if (options?.jumpToNext) {
                    await handleRunToBreakpoint(createdBreakpointId, "forward");
                }
            }
        }
    };
    const handleCreateMissingDataBreakpoint = async (request) => {
        let createdBreakpointId = null;
        const succeeded = await executeBreakpointMutation(async (sessionId) => {
            const created = await breakpointApi.createMissingData(sessionId, request);
            createdBreakpointId = created.breakpointId;
        });
        if (succeeded) {
            setBreakpointDialogOpen(false);
            setBreakpointDraft(null);
            setInspectorTab(1);
            if (createdBreakpointId) {
                setFocusedBreakpointId(createdBreakpointId);
                await handleRunToBreakpoint(createdBreakpointId, "forward");
            }
        }
    };
    const handleCreateTimelineBreakpoint = async (request) => {
        let createdBreakpointId = null;
        const succeeded = await executeBreakpointMutation(async (sessionId) => {
            const created = await breakpointApi.createTimeline(sessionId, request);
            createdBreakpointId = created.breakpointId;
        });
        if (succeeded) {
            setBreakpointDialogOpen(false);
            setBreakpointDraft(null);
            setInspectorTab(1);
            if (createdBreakpointId) {
                setFocusedBreakpointId(createdBreakpointId);
                await handleRunToBreakpoint(createdBreakpointId, "forward");
            }
        }
    };
    const pendingBookmarks = useMemo(() => ({
        adds: draftBookmarks,
        edits: bookmarkEdits,
        deletes: deletedBookmarkIds,
    }), [draftBookmarks, bookmarkEdits, deletedBookmarkIds]);
    const pendingBookmarkWork = hasPendingBookmarkChanges(pendingBookmarks);
    const notesDirty = investigationNotes !== savedNotesRef.current;
    const breakpointsDirty = breakpointBaselineRef.current !== null
        && breakpointBaselineRef.current !== snapshotBreakpoints(breakpoints, compositeBreakpoints);
    const captureDraftBookmark = (payload) => {
        const bookmark = createDraftBookmark(payload);
        setDraftBookmarks((current) => [...current, bookmark]);
        if (!context.investigationId && !persistedInvestigationIdRef.current) {
            setDraftMode(true);
        }
        setInvestigationSetupHint(null);
        setBookmarkRevision((value) => value + 1);
        const unnamed = !context.investigationId;
        setBookmarkSnackMessage(unnamed
            ? `Bookmarked sample ${bookmark.sampleSequence.toLocaleString()} in draft investigation`
            : `Bookmarked sample ${bookmark.sampleSequence.toLocaleString()}`);
        setBookmarkSnackPrompt(false);
        setBookmarkSnackOpen(true);
    };
    const editDraftOrSavedBookmark = (bookmarkId, title, annotation) => {
        const edit = { title: title?.trim() || null, annotation: annotation?.trim() || null };
        if (isDraftBookmarkId(bookmarkId)) {
            setDraftBookmarks((current) => current.map((bookmark) => (bookmark.localId === bookmarkId
                ? { ...bookmark, ...edit, modifiedAtUtc: new Date().toISOString() }
                : bookmark)));
        }
        else {
            setBookmarkEdits((current) => ({ ...current, [bookmarkId]: edit }));
        }
        setBookmarkRevision((value) => value + 1);
    };
    const deleteDraftOrSavedBookmark = (bookmarkId) => {
        if (isDraftBookmarkId(bookmarkId)) {
            setDraftBookmarks((current) => current.filter((bookmark) => bookmark.localId !== bookmarkId));
        }
        else {
            setDeletedBookmarkIds((current) => (current.includes(bookmarkId) ? current : [...current, bookmarkId]));
            setBookmarkEdits((current) => {
                if (!current[bookmarkId])
                    return current;
                const next = { ...current };
                delete next[bookmarkId];
                return next;
            });
        }
        setBookmarkRevision((value) => value + 1);
    };
    const handleQuickBookmark = (payload) => {
        if (!session?.currentSample) {
            setLoadError("No recording is loaded.");
            return;
        }
        const sequence = payload?.sequence ?? session.currentSample.sequence;
        if (!Number.isFinite(sequence)) {
            setLoadError("No sample is selected to bookmark.");
            return;
        }
        const timestampNanoseconds = payload?.timestampNanoseconds
            ?? (sequence === session.currentSample.sequence
                ? session.currentSample.timestampNanoseconds
                : session.currentSample.timestampNanoseconds);
        captureDraftBookmark({
            sampleSequence: sequence,
            timestampNanoseconds,
            title: payload?.title,
            annotation: payload?.annotation,
        });
    };
    const savedInvestigationBookmarks = useActiveInvestigationBookmarks(session?.recordingName ?? null, context.investigationId, savedProjectId, bookmarkRevision);
    const chartInvestigationBookmarks = useMemo(() => mergeVisibleBookmarks(savedInvestigationBookmarks, pendingBookmarks), [savedInvestigationBookmarks, pendingBookmarks]);
    const handleCreateCompositeBreakpoint = async (request) => {
        const succeeded = await executeBreakpointMutation(async (sessionId) => {
            await breakpointApi.createComposite(sessionId, request);
        });
        if (succeeded) {
            setCompositeDialogOpen(false);
        }
    };
    const handleSetBreakpointEnabled = (breakpointId, isEnabled) => {
        void executeBreakpointMutation(async (sessionId) => {
            await breakpointApi.setEnabled(sessionId, breakpointId, isEnabled);
        });
    };
    const handleDeleteBreakpoint = (breakpointId) => {
        void executeBreakpointMutation(async (sessionId) => {
            await breakpointApi.delete(sessionId, breakpointId);
        });
    };
    // --------------------------------------------------
    // Replay controls
    // --------------------------------------------------
    const replayControls = session ? (_jsx(ReplayControls, { currentSequence: session.currentSample?.sequence ?? 0, sampleCount: session.sampleCount, busy: loading || seeking || breakpointBusy || playbackBusy, playbackState: playbackState, onPlay: () => void handlePlay(), onPause: () => void handlePause(), onStop: () => void handleStop(), onStepForward: handleStepForward, onStepBackward: handleStepBackward, onReset: handleReset, onContinue: handleContinue })) : null;
    // --------------------------------------------------
    // Toolbar
    // --------------------------------------------------
    const toolbar = (_jsxs(Box, { sx: {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            minWidth: 0,
            gap: 1,
        }, children: [_jsxs(Box, { sx: { minWidth: 0 }, children: [_jsx(Typography, { variant: "body2", sx: { fontWeight: 600 }, noWrap: true, children: session
                            ? session.recordingName
                            : "Recording Workspace" }), session && (_jsxs(Typography, { variant: "caption", color: "text.secondary", component: "div", noWrap: true, children: [session.sampleCount.toLocaleString(), " samples"] })), session && (context.investigationName || draftMode || pendingBookmarkWork || notesDirty) && (_jsx(Chip, { size: "small", label: !context.investigationId
                            ? `Investigation: ${DRAFT_INVESTIGATION_LABEL} (unsaved)`
                            : `Investigation: ${context.investigationName ?? DRAFT_INVESTIGATION_LABEL}${(pendingBookmarkWork || notesDirty || breakpointsDirty) ? " (unsaved)" : ""}`, variant: "outlined", color: "primary", onClick: () => onSelectSection("investigations"), sx: { mt: 0.5, maxWidth: "100%" } }))] }), _jsxs(Stack, { direction: "row", spacing: 1, sx: { flexShrink: 0 }, children: [session && (_jsxs(_Fragment, { children: [_jsx(Button, { size: "small", variant: "contained", onClick: () => {
                                    void openSaveInvestigationDialog();
                                }, disabled: loading || breakpointBusy || playbackRunningRef.current || playbackBusy || saveInvestigationBusy, children: context.investigationId ? "Save investigation" : "Save as investigation" }), _jsx(Button, { size: "small", variant: "outlined", startIcon: _jsx(RefreshIcon, {}), onClick: handleRefresh, disabled: loading || breakpointBusy || playbackRunningRef.current || playbackBusy, children: "Refresh" }), _jsx(Button, { size: "small", variant: "outlined", startIcon: _jsx(AddIcon, {}), onClick: () => {
                                    setBreakpointDraft(null);
                                    setBreakpointDialogOpen(true);
                                    setInspectorTab(1);
                                }, disabled: loading || breakpointBusy || playbackRunningRef.current || playbackBusy
                                    || channels.length === 0, children: "Add breakpoint" })] })), _jsx(Button, { size: "small", variant: "contained", startIcon: _jsx(UploadFileIcon, {}), onClick: () => requestCsvWizardRef.current(null, true), disabled: loading || breakpointBusy || playbackRunningRef.current || playbackBusy, children: "Import CSV" })] })] }));
    const rememberInvestigationUiBaseline = useCallback((investigationId, uiState) => {
        investigationUiBaselineRef.current = {
            investigationId,
            snapshot: snapshotInvestigationUiState(uiState),
        };
    }, []);
    const channelNamesFor = useCallback((ids) => ids.flatMap((id) => {
        const channel = channels.find((item) => item.channelId === id);
        return channel ? [channel.name] : [];
    }), [channels]);
    const breakpointHitPayload = useCallback(() => {
        if (!breakpointHit)
            return null;
        return {
            sequenceNumber: breakpointHit.sequence,
            breakpointId: breakpointHit.breakpointId,
            label: breakpointHit.label,
        };
    }, [breakpointHit]);
    const applyInvestigationUiState = useCallback((uiState, channelList) => {
        const source = channelList ?? channels;
        const selected = resolveSavedChannelIds(source, uiState.selectedChannelNames, uiState.selectedChannelIds);
        const nextSelected = selected
            ?? source.slice(0, 3).map((channel) => channel.channelId);
        setSelectedChannelIds(nextSelected);
        const right = resolveSavedChannelIds(source, uiState.rightAxisChannelNames, uiState.rightAxisChannelIds) ?? [];
        const currentIds = new Set(source.map((channel) => channel.channelId));
        const savedPins = uiState.axisPins ?? {};
        const pinsStillValid = Object.keys(savedPins).length > 0
            && Object.keys(savedPins).every((id) => currentIds.has(id));
        const pins = pinsStillValid ? savedPins : axisPinsFromLegacyRightAxis(right);
        setAxisPins(pins);
        const viewport = uiState.chartViewport ?? null;
        if (viewport) {
            setRestoreChartViewport(viewport);
            setRestoreChartViewportRequestId((value) => value + 1);
        }
        const namesFor = (ids) => ids.flatMap((id) => {
            const channel = source.find((item) => item.channelId === id);
            return channel ? [channel.name] : [];
        });
        return {
            selectedChannelIds: nextSelected,
            rightAxisChannelIds: right,
            selectedChannelNames: namesFor(nextSelected),
            rightAxisChannelNames: namesFor(right),
            axisPins: pins,
            chartViewport: viewport,
        };
    }, [channels]);
    const resolveExportUiState = useCallback(() => ({
        selectedChannelIds,
        rightAxisChannelIds: effectiveRightAxisIds,
        selectedChannelNames: channelNamesFor(selectedChannelIds),
        rightAxisChannelNames: channelNamesFor(effectiveRightAxisIds),
        axisPins,
        chartViewport: chartViewportReaderRef.current?.read() ?? null,
    }), [selectedChannelIds, effectiveRightAxisIds, axisPins, channelNamesFor]);
    const persistInvestigation = async (input) => {
        if (!session)
            throw new Error("No recording is loaded.");
        const name = input.name.trim();
        if (!name)
            throw new Error("Enter an investigation name.");
        const investigationId = input.investigationId
            ?? persistedInvestigationIdRef.current
            ?? crypto.randomUUID();
        persistedInvestigationIdRef.current = investigationId;
        const uiState = resolveExportUiState();
        const bookmarkChanges = buildBookmarkTransaction(savedInvestigationBookmarks, pendingBookmarks);
        const exported = await investigationApi.exportSession(session.sessionId, {
            investigationId,
            name,
            description: input.description,
            projectId: input.projectId,
            uiState,
            breakpointHit: breakpointHitPayload(),
            ...(bookmarkChanges ?? {}),
        });
        setDraftBookmarks([]);
        setBookmarkEdits({});
        setDeletedBookmarkIds([]);
        setDraftMode(false);
        setSavedProjectId(input.projectId);
        savedNotesRef.current = input.description ?? "";
        setInvestigationNotes(input.description ?? "");
        breakpointBaselineRef.current = snapshotBreakpoints(breakpoints, compositeBreakpoints);
        rememberInvestigationUiBaseline(exported.investigationId, uiState);
        setActiveInvestigation({
            investigationId: exported.investigationId,
            investigationName: name,
            projectId: input.projectId,
        });
        saveInvestigationSelection({
            recordingName: session.recordingName,
            projectId: input.projectId ?? "",
            investigationId: exported.investigationId,
        });
        setBookmarkRevision((value) => value + 1);
        if (input.projectId) {
            await refreshProjectInvestigations();
        }
        return exported;
    };
    const saveRecordingAsProject = async (projectName, rootPath) => {
        if (!session)
            throw new Error("No recording is loaded.");
        const project = await projectApi.createProject({ projectName, rootPath });
        setActiveProject(project, { keepSession: true });
        await persistInvestigation({
            name: projectName,
            description: investigationNotes.trim() || null,
            projectId: project.projectId,
            investigationId: null,
        });
        setImportSuccess(`Saved as project ${project.projectName}.`);
    };
    useEffect(() => {
        registerSaveRecordingAsProject(saveRecordingAsProject);
        return () => registerSaveRecordingAsProject(null);
    }, [registerSaveRecordingAsProject, saveRecordingAsProject]);
    const isInvestigationUiDirty = useCallback(() => {
        const investigationId = context.investigationId;
        if (!investigationId || !session)
            return false;
        const baseline = investigationUiBaselineRef.current;
        if (!baseline || baseline.investigationId !== investigationId)
            return false;
        return (baseline.snapshot !==
            snapshotInvestigationUiState(resolveExportUiState()));
    }, [context.investigationId, session, resolveExportUiState]);
    const hasUnsavedInvestigationWork = useCallback(() => {
        return pendingBookmarkWork
            || notesDirty
            || breakpointsDirty
            || isInvestigationUiDirty();
    }, [pendingBookmarkWork, notesDirty, breakpointsDirty, isInvestigationUiDirty]);
    useEffect(() => {
        const warnBeforeUnload = (event) => {
            if (!hasUnsavedInvestigationWork())
                return;
            event.preventDefault();
            event.returnValue = "Evidence in this investigation is not saved yet.";
        };
        window.addEventListener("beforeunload", warnBeforeUnload);
        return () => window.removeEventListener("beforeunload", warnBeforeUnload);
    }, [hasUnsavedInvestigationWork]);
    useEffect(() => {
        if (!firstInvestigationGuide)
            return;
        if (section === "analysis" && breakpointHit) {
            setGuideInspectedChange(true);
        }
    }, [firstInvestigationGuide, section, breakpointHit]);
    const openSaveInvestigationDialog = useCallback(async () => {
        if (!session)
            return;
        const updating = Boolean(persistedInvestigationIdRef.current || context.investigationId);
        const suggestedName = suggestedInvestigationName(session.recordingName);
        setSaveInvestigationError(null);
        setSaveInvestigationDescription(investigationNotes);
        setSaveNewProjectName("");
        setSaveNewProjectRoot("");
        setSaveInvestigationProjectId(updating ? (savedProjectId ?? "") : "");
        setSaveInvestigationName(updating ? (context.investigationName?.trim() || suggestedName) : suggestedName);
        try {
            const projects = await projectApi.getOpenProjects();
            setSaveInvestigationProjects(projects);
        }
        catch {
            setSaveInvestigationProjects([]);
        }
        setSaveInvestigationOpen(true);
    }, [context.investigationId, context.investigationName, investigationNotes, savedProjectId, session]);
    const handleSaveInvestigation = async () => {
        if (!session)
            return;
        const name = saveInvestigationName.trim();
        if (!name) {
            setSaveInvestigationError("Enter an investigation name.");
            return;
        }
        setSaveInvestigationBusy(true);
        setSaveInvestigationError(null);
        try {
            let projectId = saveInvestigationProjectId.trim() || null;
            if (saveInvestigationProjectId === NEW_PROJECT_DESTINATION) {
                const projectName = saveNewProjectName.trim();
                const rootPath = saveNewProjectRoot.trim();
                if (!projectName || !rootPath) {
                    setSaveInvestigationError("Enter a project name and root directory, or choose No project.");
                    return;
                }
                const project = await projectApi.createProject({ projectName, rootPath });
                setActiveProject(project, { keepSession: true });
                projectId = project.projectId;
            }
            await persistInvestigation({
                name,
                description: saveInvestigationDescription.trim() || null,
                projectId,
                investigationId: persistedInvestigationIdRef.current || context.investigationId || null,
            });
            setSaveInvestigationOpen(false);
            setImportSuccess(`Saved investigation ${name}.`);
            if (continueAfterSaveRef.current) {
                continueAfterSaveRef.current = false;
                const pending = pendingSessionNavRef.current;
                const pendingWizard = pendingWizardRef.current;
                pendingSessionNavRef.current = null;
                pendingWizardRef.current = null;
                if (pending) {
                    void runSessionNavigation(pending);
                }
                if (pendingWizard) {
                    openCsvWizard(pendingWizard.file, pendingWizard.confirmTimestamp);
                }
            }
        }
        catch (error) {
            setSaveInvestigationError(errorMessage(error, "Unable to save this investigation."));
        }
        finally {
            setSaveInvestigationBusy(false);
        }
    };
    const openCsvWizard = useCallback((file, confirmTimestamp) => {
        setLoadError(null);
        setWizardSessionId(null);
        setWizardFile(file);
        setWizardConfirmTimestamp(confirmTimestamp);
        setWizardOpen(true);
        if (file?.name !== FIRST_INVESTIGATION_FILE) {
            setFirstInvestigationGuide(false);
            setGuideInspectedChange(false);
        }
    }, []);
    const requestCsvWizard = useCallback((file, confirmTimestamp) => {
        if (file && !isCsvFile(file)) {
            setLoadError("Drop a .csv file to open a session.");
            return;
        }
        if (wizardOpen || loading)
            return;
        if (hasUnsavedInvestigationWork()) {
            pendingWizardRef.current = { file, confirmTimestamp };
            setSessionNavDiscardOpen(true);
            return;
        }
        openCsvWizard(file, confirmTimestamp);
    }, [wizardOpen, loading, hasUnsavedInvestigationWork, openCsvWizard]);
    useEffect(() => {
        requestCsvWizardRef.current = requestCsvWizard;
    }, [requestCsvWizard]);
    const handleWizardImported = async (result) => {
        const loaded = await loadRecording(result.sessionId, { selectChannels: "none" });
        if (loaded)
            setWizardSessionId(result.sessionId);
        if (loaded && wizardFile?.name === FIRST_INVESTIGATION_FILE) {
            setFirstInvestigationGuide(true);
            setGuideInspectedChange(false);
        }
        return loaded !== null;
    };
    const openSampleRecording = async () => {
        if (sampleRecordingBusy)
            return;
        setSampleRecordingBusy(true);
        setLoadError(null);
        try {
            const response = await fetch(FIRST_INVESTIGATION_URL);
            if (!response.ok) {
                throw new Error("The sample recording could not be loaded.");
            }
            const blob = await response.blob();
            const file = new File([blob], FIRST_INVESTIGATION_FILE, { type: "text/csv" });
            requestCsvWizardRef.current(file, false);
        }
        catch (error) {
            setLoadError(errorMessage(error, "The sample recording could not be loaded."));
        }
        finally {
            setSampleRecordingBusy(false);
        }
    };
    const registerSessionInActiveProject = async () => {
        if (!activeProject || !session)
            return;
        await persistInvestigation({
            name: context.investigationName?.trim() || session.recordingName,
            description: investigationNotes.trim() || null,
            projectId: activeProject.projectId,
            investigationId: persistedInvestigationIdRef.current || context.investigationId || null,
        });
    };
    const closeCsvWizard = (imported) => {
        setWizardOpen(false);
        setWizardFile(null);
        setBreakpointDialogOpen(false);
        setBreakpointDraft(null);
        setCompositeDialogOpen(false);
        if (imported) {
            void registerSessionInActiveProject().catch((error) => {
                setLoadError(error instanceof Error ? error.message : "Unable to save this recording in the active project.");
            });
            onSelectSection("recordings");
        }
    };
    const completeCsvWizard = async (mode) => {
        try {
            await registerSessionInActiveProject();
        }
        catch (error) {
            setLoadError(error instanceof Error ? error.message : "Unable to save this recording in the active project.");
        }
        const breakpointCount = breakpoints.length + compositeBreakpoints.length;
        setWizardOpen(false);
        setWizardFile(null);
        setBreakpointDialogOpen(false);
        setBreakpointDraft(null);
        setCompositeDialogOpen(false);
        onSelectSection("recordings");
        setReplayCursorVisible(true);
        setInspectorTab(breakpointCount > 0 ? 1 : 0);
        if (mode !== "run")
            return;
        const reset = await handleReset();
        if (!reset)
            return;
        if (breakpointCount > 0) {
            await handleContinue();
            return;
        }
        await handlePlay(reset);
    };
    const registerChartViewportReader = useCallback((reader) => {
        chartViewportReaderRef.current = reader;
    }, []);
    // --------------------------------------------------
    // Chart
    // --------------------------------------------------
    const chart = (_jsxs(Box, { sx: {
            display: "flex",
            flexDirection: "column",
            width: "100%",
            height: "100%",
            minWidth: 0,
            minHeight: 0,
            position: "relative",
        }, children: [loading && (_jsx(Box, { sx: {
                    position: "absolute",
                    inset: 0,
                    zIndex: 2,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    bgcolor: "background.paper",
                    opacity: 0.85,
                }, children: _jsx(CircularProgress, { size: 30 }) })), session ? (_jsx(Box, { sx: {
                    flex: 1,
                    minWidth: 0,
                    minHeight: 0,
                    overflow: "hidden",
                }, children: _jsx(RecordingChart, { sessionId: session.sessionId, sampleCount: session.sampleCount, channels: channels, selectedChannelIds: selectedChannelIds, axisPins: axisPins, onAxisPinChange: handleAxisPinChange, onClearAxisPins: clearAllAxisPins, onEffectiveRightAxisChange: setEffectiveRightAxisIds, onSeriesColorsChange: setSeriesColors, currentSequence: session.currentSample?.sequence ?? null, showCursor: replayCursorVisible, playbackState: playbackState, slidingWindow: slidingWindow, currentTimestampNanoseconds: session.currentSample?.timestampNanoseconds ?? null, timestampOrigin: session.timestampOrigin ?? "Unix", onSeek: handleSeek, onScrubStart: handleScrubStart, onScrubEnd: (sequence) => void handleScrubEnd(sequence), onOpenBreakpointDialog: handleOpenBreakpointDialog, onQuickBookmarkSample: (payload) => void handleQuickBookmark(payload), investigationBookmarks: chartInvestigationBookmarks, timelineEvents: recordingTimeline?.events ?? [], timelineStages: recordingTimeline?.stages ?? [], viewportFocusRequestId: viewportFocusRequestId, viewportFocusSequence: viewportFocusSequence, restoreChartViewport: restoreChartViewport, restoreChartViewportRequestId: restoreChartViewportRequestId, registerChartViewportReader: registerChartViewportReader, breakpoints: breakpoints, compositeBreakpoints: compositeBreakpoints, breakpointHitsRefreshKey: breakpointHitsRefreshKey, onBreakpointTimelineHit: (sequence, breakpointId) => {
                        setFocusedBreakpointId(breakpointId);
                        setInspectorTab(1);
                        setViewportFocusSequence(sequence);
                        setViewportFocusRequestId((value) => value + 1);
                    } }) })) : (_jsxs(Box, { sx: {
                    display: "flex",
                    flex: 1,
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 1.5,
                    textAlign: "center",
                    px: 2,
                }, children: [_jsx(ShowChartIcon, { sx: {
                            fontSize: 56,
                            color: "text.disabled",
                        } }), _jsx(Typography, { variant: "h6", sx: { fontWeight: 600 }, children: "No recording loaded" }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Import a CSV recording to begin exploring and debugging time-series data." }), _jsx(Button, { variant: "outlined", startIcon: _jsx(UploadFileIcon, {}), onClick: () => requestCsvWizardRef.current(null, true), sx: { mt: 1 }, children: "Import CSV" })] }))] }));
    // --------------------------------------------------
    // Inspector: Channels | Breakpoints | Values
    // --------------------------------------------------
    const channelPanel = (_jsxs(Box, { sx: {
            display: "flex",
            flexDirection: "column",
            height: "100%",
            minHeight: 0,
        }, children: [_jsxs(Tabs, { value: inspectorTab, onChange: (_, value) => setInspectorTab(value), variant: "fullWidth", sx: {
                    flexShrink: 0,
                    minHeight: 34,
                    "& .MuiTab-root": {
                        minHeight: 34,
                        minWidth: 0,
                        px: 0.5,
                        fontSize: "0.72rem",
                        textTransform: "none",
                    },
                }, children: [_jsx(Tab, { label: "Channels" }), _jsx(Tab, { label: "Breakpoints" }), _jsx(Tab, { label: "Values" }), _jsx(Tab, { label: "Timeline" })] }), _jsx(Box, { role: "tabpanel", hidden: inspectorTab !== 0, sx: {
                    flex: "1 1 0%",
                    minHeight: 0,
                    overflowY: "auto",
                    overflowX: "hidden",
                    scrollbarGutter: "stable",
                    overscrollBehavior: "contain",
                    display: inspectorTab === 0 ? "block" : "none",
                }, children: _jsx(ChannelSelectionPanel, { channels: channels, selectedChannelIds: selectedChannelIds, axisPins: axisPins, effectiveRightAxisChannelIds: effectiveRightAxisIds, onSelectionChange: handleChannelSelectionChange, onAxisPinChange: handleAxisPinChange, onClearAllAxisPins: clearAllAxisPins }) }), _jsx(Box, { role: "tabpanel", hidden: inspectorTab !== 1, sx: {
                    flex: "1 1 0%",
                    minHeight: 0,
                    overflowY: "auto",
                    overflowX: "hidden",
                    scrollbarGutter: "stable",
                    overscrollBehavior: "contain",
                    display: inspectorTab === 1 ? "block" : "none",
                }, children: session && (_jsx(BreakpointPanel, { breakpoints: breakpoints, compositeBreakpoints: compositeBreakpoints, channels: channels, loading: loading, busy: breakpointBusy || seeking || playbackRunningRef.current || playbackBusy, error: breakpointError, onAdd: () => {
                        setBreakpointDraft(null);
                        setBreakpointDialogOpen(true);
                    }, onRunTo: (breakpointId, direction) => {
                        void handleRunToBreakpoint(breakpointId, direction);
                    }, focusedBreakpointId: focusedBreakpointId, coverage: breakpointCoverage, onAddComposite: () => setCompositeDialogOpen(true), onSetEnabled: handleSetBreakpointEnabled, onDelete: handleDeleteBreakpoint })) }), _jsx(Box, { role: "tabpanel", hidden: inspectorTab !== 2, sx: {
                    flex: "1 1 0%",
                    minHeight: 0,
                    overflowY: "auto",
                    overflowX: "hidden",
                    scrollbarGutter: "stable",
                    overscrollBehavior: "contain",
                    display: inspectorTab === 2 ? "block" : "none",
                }, children: session?.currentSample ? (_jsx(ChannelList, { sample: session.currentSample, previousSample: previousWatchSample, channels: channels, selectedChannelIds: selectedChannelIds, seriesColors: valueSeriesColors, navigationBusy: loading || breakpointBusy || playbackRunningRef.current || playbackBusy, onNextChange: (channelId) => void handleChangeNavigation(channelId, "next"), onPreviousChange: (channelId) => void handleChangeNavigation(channelId, "previous") })) : (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { p: 2 }, children: "No current sample available." })) }), _jsx(Box, { role: "tabpanel", hidden: inspectorTab !== 3, sx: {
                    flex: "1 1 0%",
                    minHeight: 0,
                    overflow: "hidden",
                    display: inspectorTab === 3 ? "flex" : "none",
                    flexDirection: "column",
                    p: 1,
                }, children: _jsx(RecordingTimelinePanel, { timeline: recordingTimeline, loading: timelineLoading, currentSequence: session?.currentSample?.sequence ?? null, onSeek: (sequence) => void handleSeek(sequence) }) })] }));
    // --------------------------------------------------
    // Status bar
    // --------------------------------------------------
    const details = (_jsxs(Box, { sx: {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 2,
            minHeight: 22,
            px: 0.25,
        }, children: [_jsx(Typography, { variant: "caption", color: "text.secondary", noWrap: true, sx: { fontSize: "0.68rem" }, children: session
                    ? `Session: ${session.sessionId}`
                    : "Ready" }), _jsxs(Typography, { variant: "caption", color: "text.secondary", children: [channels.length, " channels"] })] }));
    const navigationBusy = loading || seeking || breakpointBusy ||
        playbackRunningRef.current || playbackBusy;
    const executeOpenInvestigation = async (investigationId, projectId) => {
        cancelLocalPlayback();
        setLoadError(null);
        setLoading(true);
        try {
            const opened = await investigationApi.openInvestigation(investigationId, {
                projectId: projectId || null,
                closeSessionId: session?.sessionId ?? null,
            });
            const document = await investigationApi.getInvestigation(investigationId, projectId || null);
            const loadedChannels = await loadRecording(opened.sessionId, {
                selectChannels: document.uiState ? "none" : "default",
                resumeCursor: false,
            });
            if (!loadedChannels)
                return;
            const savedHit = document.session.breakpointHit;
            setBreakpointHit(savedHit
                ? {
                    sequence: savedHit.sequenceNumber,
                    breakpointId: savedHit.breakpointId ?? null,
                    label: savedHit.label ?? null,
                }
                : null);
            if (document.uiState) {
                const uiState = {
                    selectedChannelIds: document.uiState.selectedChannelIds ?? [],
                    rightAxisChannelIds: document.uiState.rightAxisChannelIds ?? [],
                    selectedChannelNames: document.uiState.selectedChannelNames ?? [],
                    rightAxisChannelNames: document.uiState.rightAxisChannelNames ?? [],
                    axisPins: document.uiState.axisPins,
                    chartViewport: document.uiState.chartViewport ?? null,
                };
                const restored = applyInvestigationUiState(uiState, loadedChannels);
                rememberInvestigationUiBaseline(investigationId, restored);
            }
            const name = document.metadata?.name?.trim() ||
                opened.investigationName ||
                opened.recordingName;
            const description = document.metadata?.description?.trim() ?? "";
            savedNotesRef.current = description;
            setInvestigationNotes(description);
            setSavedProjectId(projectId || null);
            persistedInvestigationIdRef.current = investigationId;
            setDraftMode(false);
            setActiveInvestigation({
                investigationId,
                investigationName: name,
                projectId: projectId || null,
            });
            if (opened.recordingName) {
                saveInvestigationSelection({
                    recordingName: opened.recordingName,
                    projectId: projectId || "",
                    investigationId,
                });
            }
            setBookmarkRevision((value) => value + 1);
            onInvestigationOpened?.(investigationId, projectId);
            onSelectSection("recordings");
        }
        catch (error) {
            if (error instanceof ApiError
                && error.status === 404
                && loadLastInvestigation()?.investigationId === investigationId) {
                clearLastInvestigation();
            }
            const message = formatOpenInvestigationError(error);
            setLoadError(message);
            if (message.includes("local catalog")
                || message.includes("Import the CSV")) {
                onSelectSection("recordings");
            }
        }
        finally {
            setLoading(false);
        }
    };
    const openInvestigationRef = useRef(executeOpenInvestigation);
    useEffect(() => {
        openInvestigationRef.current = executeOpenInvestigation;
    });
    useEffect(() => {
        if (!investigationRequest)
            return;
        if (investigationRequest.nonce === seenInvestigationRequestRef.current)
            return;
        seenInvestigationRequestRef.current = investigationRequest.nonce;
        void openInvestigationRef.current(investigationRequest.investigationId, investigationRequest.projectId);
    }, [investigationRequest]);
    const handleOpenInvestigation = async (investigationId, projectId) => {
        requestSessionNavigation({
            kind: "open",
            investigationId,
            projectId,
        });
    };
    const deepLinkStartedRef = useRef(null);
    useEffect(() => {
        if (!deepLinkInvestigation)
            return;
        const { investigationId, projectId } = deepLinkInvestigation;
        const key = `${investigationId}:${projectId}`;
        if (deepLinkStartedRef.current === key)
            return;
        deepLinkStartedRef.current = key;
        onDeepLinkHandled?.();
        void handleOpenInvestigation(investigationId, projectId);
    }, [deepLinkInvestigation, onDeepLinkHandled]);
    const projectsView = (_jsx(Box, { sx: {
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
        }, children: _jsx(ProjectDashboard, { onOpenInvestigation: handleOpenInvestigation, openInvestigationBusy: navigationBusy }) }));
    const analysisView = (_jsx(Box, { sx: {
            flex: 1,
            minHeight: 0,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
        }, children: _jsx(AnalysisPanel, { session: session, channels: channels, selectedChannelIds: selectedChannelIds, breakpointKey: [
                ...breakpoints.map((item) => `${item.breakpointId}:${item.isEnabled}`),
                ...compositeBreakpoints.map((item) => `${item.breakpointId}:${item.isEnabled}`),
            ].join("|"), breakpointHit: breakpointHit, onInspectSample: (sequence) => {
                void handleSeek(sequence).then(() => onSelectSection("recordings"));
            }, onBookmarkChange: (request) => {
                void handleQuickBookmark({
                    sequence: request.sequence,
                    title: request.title,
                    annotation: request.annotation,
                });
            } }) }));
    const settingsView = (_jsx(Box, { sx: {
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
        }, children: _jsx(AppSettingsPanel, { themeMode: themeMode, onToggleTheme: onToggleTheme ?? (() => undefined), slidingWindow: slidingWindow, onSlidingWindowChange: updateSlidingWindow }) }));
    const investigationsView = (_jsxs(Box, { sx: {
            flex: 1,
            minHeight: 0,
            overflow: "hidden",
            display: "flex",
            flexDirection: { xs: "column", md: "row" },
            gap: 2,
            p: { xs: 0.5, md: 1 },
        }, children: [_jsx(Box, { sx: {
                    flex: { xs: "0 0 auto", md: "0 0 360px" },
                    minHeight: 0,
                    maxHeight: { xs: 280, md: "100%" },
                    overflowY: "auto",
                }, children: _jsx(InvestigationsHomePanel, { title: "Workspace investigations", showDelete: true, onOpen: handleOpenInvestigation, busy: loading || navigationBusy, onListChanged: () => setBookmarkRevision((value) => value + 1) }) }), _jsx(Box, { sx: {
                    flex: 1,
                    minHeight: 0,
                    minWidth: 0,
                    overflowY: "auto",
                }, children: _jsx(InvestigationPanel, { sessionId: session?.sessionId ?? null, recordingName: session?.recordingName ?? null, currentSequence: session?.currentSample?.sequence ?? null, currentTimestampNanoseconds: session?.currentSample?.timestampNanoseconds ?? null, timestampOrigin: session?.timestampOrigin ?? "Unix", navigationBusy: navigationBusy, setupHint: investigationSetupHint, selectedChannelIds: selectedChannelIds, onSeek: (sequence) => void handleSeek(sequence), onBookmarksChanged: () => {
                        setBookmarkRevision((value) => value + 1);
                    }, onRestoreUiState: applyInvestigationUiState, resolveExportUiState: resolveExportUiState, isUiStateDirty: isInvestigationUiDirty, isInvestigationDirty: hasUnsavedInvestigationWork, onUiStateBaselineSaved: rememberInvestigationUiBaseline, onOpenInvestigation: handleOpenInvestigation, breakpointHit: breakpointHitPayload(), pendingBookmarks: pendingBookmarks, isolateDraft: draftMode && !context.investigationId, linkedProjectId: savedProjectId, notes: investigationNotes, onNotesChange: setInvestigationNotes, onNotesBaseline: (value) => {
                        savedNotesRef.current = value;
                        setInvestigationNotes(value);
                    }, onCaptureBookmark: captureDraftBookmark, onEditBookmark: editDraftOrSavedBookmark, onDeleteBookmark: deleteDraftOrSavedBookmark, onDiscardUnsaved: () => {
                        setDraftBookmarks([]);
                        setBookmarkEdits({});
                        setDeletedBookmarkIds([]);
                        setInvestigationNotes(savedNotesRef.current);
                        if (!context.investigationId) {
                            setDraftMode(false);
                            persistedInvestigationIdRef.current = null;
                        }
                    }, onPersistInvestigation: async (input) => {
                        await persistInvestigation({
                            ...input,
                            investigationId: input.investigationId
                                || persistedInvestigationIdRef.current
                                || context.investigationId
                                || null,
                        });
                    } }) })] }));
    const dashboardView = (_jsx(RecordingDebuggerDashboard, { session: session, channelCount: channels.length, breakpoints: breakpoints, compositeBreakpoints: compositeBreakpoints, onImport: () => requestCsvWizardRef.current(null, true), onOpenTriage: () => onSelectSection("triage"), onQuickOpenFile: (file) => requestCsvWizardRef.current(file, false), quickOpenBusy: wizardOpen || sampleRecordingBusy, onTrySample: () => void openSampleRecording(), onResumeDebugging: () => onSelectSection("recordings"), onManageBreakpoints: () => {
            onSelectSection("recordings");
            setInspectorTab(1);
        }, onOpenInvestigations: () => onSelectSection("investigations"), onGoToSample: (sequence) => {
            void handleSeek(sequence).then(() => onSelectSection("recordings"));
        }, bookmarkRefreshKey: bookmarkRevision, onOpenInvestigation: handleOpenInvestigation, openInvestigationBusy: loading || navigationBusy, liveBookmarks: chartInvestigationBookmarks, investigationLabel: context.investigationName
            ?? ((draftMode || pendingBookmarkWork) ? DRAFT_INVESTIGATION_LABEL : null), bookmarksAreDraft: !context.investigationId && (draftMode || pendingBookmarkWork) }));
    const sectionPlaceholder = (_jsx(Box, { sx: {
            display: "flex",
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            px: 2,
        }, children: _jsx(Typography, { variant: "body2", color: "text.secondary", sx: { textAlign: "center" }, children: "This section is not available yet. Open the Dashboard or Recordings view." }) }));
    // --------------------------------------------------
    // Render
    // --------------------------------------------------
    return (_jsxs(_Fragment, { children: [_jsxs(Box, { sx: {
                    display: "flex",
                    flexDirection: "column",
                    flex: 1,
                    width: "100%",
                    height: "100%",
                    minWidth: 0,
                    minHeight: 0,
                    overflow: "hidden",
                }, children: [firstInvestigationGuide && session && (section === "recordings" || section === "analysis") && (_jsx(FirstInvestigationGuide, { step: firstInvestigationStep({
                            breakpointCount: breakpoints.length + compositeBreakpoints.length,
                            hasHit: breakpointHit !== null,
                            inspectedChange: guideInspectedChange,
                            bookmarkCount: chartInvestigationBookmarks.length,
                            saved: Boolean(context.investigationId),
                            unsavedEvidence: pendingBookmarkWork,
                        }), onDismiss: () => setFirstInvestigationGuide(false) })), breakpointHit && (section === "recordings" || section === "analysis") && (_jsxs(Alert, { severity: "info", sx: { flexShrink: 0, mb: 0.5 }, action: section === "analysis" ? undefined : (_jsx(Button, { color: "inherit", size: "small", onClick: () => onSelectSection("analysis"), children: "What changed" })), children: ["Breakpoint hit at sample ", breakpointHit.sequence.toLocaleString(), breakpointHit.label ? ` (${breakpointHit.label})` : "", ". Step backward to inspect the lead-up. This event stays pinned when the cursor moves."] })), (loadError || importSuccess) && (_jsxs(Box, { sx: { flexShrink: 0, mb: 0.5 }, children: [loadError && (_jsx(Alert, { severity: "error", onClose: () => setLoadError(null), children: loadError })), importSuccess && (_jsx(Alert, { severity: "success", onClose: () => setImportSuccess(null), children: importSuccess }))] })), section === "dashboard" ? dashboardView
                        : section === "investigations" ? investigationsView
                            : section === "triage" ? (_jsx(Box, { sx: { flex: 1, minHeight: 0, overflowY: "auto" }, children: _jsx(TriageCatalogPanel, { onOpened: handleTriageOpen }) }))
                                : section === "recordings" ? (session ? (_jsx(RecordingWorkspace, { toolbar: toolbar, chart: chart, channels: channelPanel, replayControls: replayControls, details: details })) : (_jsxs(Box, { sx: {
                                        flex: 1,
                                        minHeight: 0,
                                        overflowY: "auto",
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: 3,
                                        p: 1,
                                    }, children: [_jsx(RecordingsCatalogPanel, { busy: loading || sampleRecordingBusy, onImport: () => requestCsvWizardRef.current(null, true), onTrySample: () => void openSampleRecording(), onOpened: (result) => void handleImportSuccess(result) }), _jsx(InvestigationsResumeList, { busy: loading, onOpen: handleOpenInvestigation })] }))) : section === "projects" ? projectsView
                                    : section === "analysis" ? analysisView
                                        : section === "settings" ? settingsView
                                            : sectionPlaceholder] }), _jsx(CsvOpenWizard, { open: wizardOpen, initialFile: wizardFile, confirmTimestamp: wizardConfirmTimestamp, guide: wizardFile?.name === FIRST_INVESTIGATION_FILE, sessionReady: wizardSessionId !== null
                    && session?.sessionId === wizardSessionId
                    && !loading, channels: channels, selectedChannelIds: selectedChannelIds, onSelectionChange: handleChannelSelectionChange, breakpoints: breakpoints, compositeBreakpoints: compositeBreakpoints, breakpointBusy: breakpointBusy, breakpointError: breakpointError, onAddBreakpoint: () => {
                    setBreakpointDraft(null);
                    setBreakpointDialogOpen(true);
                }, onAddComposite: () => setCompositeDialogOpen(true), onSetBreakpointEnabled: handleSetBreakpointEnabled, onDeleteBreakpoint: handleDeleteBreakpoint, onImported: handleWizardImported, onClose: closeCsvWizard, onFinish: (mode) => void completeCsvWizard(mode) }), _jsx(BreakpointDialog, { open: breakpointDialogOpen, channels: channels, channelExtents: channelExtents, seriesColors: valueSeriesColors, busy: breakpointBusy, draft: breakpointDraft, timeline: recordingTimeline, onClose: () => {
                    if (!breakpointBusy) {
                        setBreakpointDialogOpen(false);
                        setBreakpointDraft(null);
                    }
                }, onCreate: (request) => handleCreateBreakpoint(request), onCreateMissingData: handleCreateMissingDataBreakpoint, onCreateTimeline: handleCreateTimelineBreakpoint }), _jsx(CompositeBreakpointDialog, { open: compositeDialogOpen, channels: channels, channelExtents: channelExtents, seriesColors: valueSeriesColors, busy: breakpointBusy, error: breakpointError, onClose: () => {
                    if (!breakpointBusy)
                        setCompositeDialogOpen(false);
                }, onCreate: handleCreateCompositeBreakpoint }), _jsxs(Dialog, { open: saveInvestigationOpen, onClose: () => {
                    if (saveInvestigationBusy)
                        return;
                    setSaveInvestigationOpen(false);
                    setSaveInvestigationError(null);
                    continueAfterSaveRef.current = false;
                    pendingSessionNavRef.current = null;
                    pendingWizardRef.current = null;
                }, children: [_jsx(DialogTitle, { children: context.investigationId ? "Save investigation" : "Save as investigation" }), _jsx(DialogContent, { sx: { pt: 1.5, minWidth: 360 }, children: _jsxs(Stack, { spacing: 1.5, sx: { mt: 0.5 }, children: [_jsxs(FormControl, { size: "small", fullWidth: true, children: [_jsx(InputLabel, { id: "save-investigation-project-label", children: "Project" }), _jsxs(Select, { labelId: "save-investigation-project-label", label: "Project", displayEmpty: true, value: saveInvestigationProjectId, onChange: (event) => setSaveInvestigationProjectId(event.target.value), children: [_jsx(MenuItem, { value: "", children: "No project" }), saveInvestigationProjects.map((project) => (_jsx(MenuItem, { value: project.projectId, children: project.projectName }, project.projectId))), _jsx(MenuItem, { value: NEW_PROJECT_DESTINATION, children: "New project\u2026" })] }), _jsx(FormHelperText, { children: "Optional. No project keeps this investigation in the workspace list." })] }), saveInvestigationProjectId === NEW_PROJECT_DESTINATION && (_jsxs(_Fragment, { children: [_jsx(TextField, { size: "small", label: "Project name", value: saveNewProjectName, onChange: (event) => setSaveNewProjectName(event.target.value), disabled: saveInvestigationBusy, fullWidth: true }), _jsx(TextField, { size: "small", label: "Root directory", value: saveNewProjectRoot, onChange: (event) => setSaveNewProjectRoot(event.target.value), placeholder: "C:\\MetricBreak\\Projects\\MyProject", helperText: "Folder on the machine running the MetricBreak API.", disabled: saveInvestigationBusy, fullWidth: true })] })), _jsx(TextField, { size: "small", label: "Investigation name", value: saveInvestigationName, onChange: (event) => setSaveInvestigationName(event.target.value), placeholder: session?.recordingName?.replace(/\.csv$/i, "") || "Investigation", fullWidth: true }), _jsx(TextField, { size: "small", label: "Description (optional)", value: saveInvestigationDescription, onChange: (event) => setSaveInvestigationDescription(event.target.value), placeholder: "What did you find?", fullWidth: true, multiline: true, minRows: 2 }), saveInvestigationError && (_jsx(Alert, { severity: "error", children: saveInvestigationError }))] }) }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: () => {
                                    if (saveInvestigationBusy)
                                        return;
                                    setSaveInvestigationOpen(false);
                                    setSaveInvestigationError(null);
                                    continueAfterSaveRef.current = false;
                                    pendingSessionNavRef.current = null;
                                    pendingWizardRef.current = null;
                                }, children: "Cancel" }), _jsx(Button, { variant: "contained", onClick: () => {
                                    void handleSaveInvestigation();
                                }, disabled: saveInvestigationBusy, children: saveInvestigationBusy ? "Saving..." : (context.investigationId ? "Save investigation" : "Save as investigation") })] })] }), _jsxs(Dialog, { open: sessionNavDiscardOpen, onClose: () => {
                    setSessionNavDiscardOpen(false);
                    pendingSessionNavRef.current = null;
                    pendingWizardRef.current = null;
                }, children: [_jsx(DialogTitle, { children: "Save investigation before leaving this recording?" }), _jsx(DialogContent, { children: _jsx(DialogContentText, { children: "Bookmarks, notes, breakpoints, or the chart layout are not saved yet. Save, discard, or stay on this recording." }) }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: () => {
                                    setSessionNavDiscardOpen(false);
                                    pendingSessionNavRef.current = null;
                                    pendingWizardRef.current = null;
                                }, children: "Cancel" }), _jsx(Button, { onClick: () => {
                                    setSessionNavDiscardOpen(false);
                                    continueAfterSaveRef.current = true;
                                    void openSaveInvestigationDialog();
                                }, children: "Save and continue" }), _jsx(Button, { color: "warning", onClick: () => {
                                    const pending = pendingSessionNavRef.current;
                                    const pendingWizard = pendingWizardRef.current;
                                    setSessionNavDiscardOpen(false);
                                    pendingSessionNavRef.current = null;
                                    pendingWizardRef.current = null;
                                    setDraftBookmarks([]);
                                    setBookmarkEdits({});
                                    setDeletedBookmarkIds([]);
                                    setDraftMode(false);
                                    setInvestigationNotes(savedNotesRef.current);
                                    persistedInvestigationIdRef.current = null;
                                    if (pending) {
                                        void runSessionNavigation(pending);
                                    }
                                    if (pendingWizard) {
                                        openCsvWizard(pendingWizard.file, pendingWizard.confirmTimestamp);
                                    }
                                }, children: "Discard and continue" })] })] }), _jsx(Snackbar, { open: bookmarkSnackOpen, autoHideDuration: bookmarkSnackPrompt ? 8000 : 4000, onClose: (_event, reason) => {
                    if (reason === "clickaway")
                        return;
                    setBookmarkSnackOpen(false);
                    setBookmarkSnackPrompt(false);
                }, message: bookmarkSnackMessage, action: bookmarkSnackPrompt ? (_jsx(Button, { color: "inherit", size: "small", onClick: () => {
                        const hit = bookmarkHitSampleRef.current;
                        setBookmarkSnackOpen(false);
                        setBookmarkSnackPrompt(false);
                        handleQuickBookmark(hit
                            ? {
                                sequence: hit.sequence,
                                timestampNanoseconds: hit.timestampNanoseconds,
                            }
                            : undefined);
                    }, children: "Bookmark hit" })) : undefined })] }));
}
