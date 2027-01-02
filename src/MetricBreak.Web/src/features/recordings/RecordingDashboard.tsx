import { useDomainPresentation } from "../../presentation/DomainPresentationProvider";
import { maintainReplaySessionLease, releaseUnadoptedSession } from "./sessionLifecycle";
import { RecordingInspector, type InspectorTab } from "./RecordingInspector";
import { RecordingToolbar, type TreatmentWorkspaceMode } from "./RecordingToolbar";
import { TreatmentOverviewTimeline } from "./TreatmentOverviewTimeline";
import { SaveInvestigationDialog } from "./SaveInvestigationDialog";
import { useRecordingChartChannels } from "./useRecordingChartChannels";
import { useRecordingChartViewport } from "./useRecordingChartViewport";
import { usePreviousWatchSample } from "./usePreviousWatchSample";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";

import UploadFileIcon from "@mui/icons-material/UploadFile";
import ShowChartIcon from "@mui/icons-material/ShowChart";

import { ChannelSelectionPanel } from "./ChannelSelectionPanel";
import { ChannelList } from "./ChannelList";
import { RecordingWorkspace } from "./RecordingWorkspace";
import {
  RecordingChart,
} from "./RecordingChart";
import { CsvOpenWizard, type CsvWizardFinish } from "./CsvOpenWizard";
import { MustangDrawDemoDialog } from "../demo/MustangDrawDemoDialog";
import { BulkTreatmentImportDialog } from "./BulkTreatmentImportDialog";
import { bulkImportNoticeText, type BulkImportSummary } from "./bulkImportCompletion";
import { ReplayControls } from "./ReplayControls";
import { BreakpointPanel } from "./BreakpointPanel";
import { AnomalyScanPanel, type TimelineScanState } from "./AnomalyScanPanel";
import { RecordingTimelinePanel } from "./RecordingTimelinePanel";
import { recordingTimelineApi } from "./recordingTimelineApi";
import type { RecordingTimeline } from "./recordingTimelineTypes";
import { BreakpointDialog, type BreakpointDialogDraft } from "./BreakpointDialog";
import { CompositeBreakpointDialog } from "./CompositeBreakpointDialog";
import { InvestigationPanel } from "../investigations/InvestigationPanel";
import { InvestigationExplorer } from "../investigations/InvestigationExplorer";
import { InvestigationsResumeList } from "../investigations/InvestigationsResumeList";
import { saveInvestigationSelection } from "../investigations/investigationSelectionStorage";
import { BookmarkEditorDialog } from "../investigations/BookmarkEditorDialog";
import { formatBookmarkTime } from "../investigations/formatBookmarkTime";
import { useActiveInvestigationBookmarks } from "../investigations/useActiveInvestigationBookmarks";
import {
  buildBookmarkTransaction,
  createDraftBookmark,
  hasPendingBookmarkChanges,
  isDraftBookmarkId,
  mergeVisibleBookmarks,
  snapshotBreakpoints,
  suggestedInvestigationName,
  type BookmarkEdit,
  type DraftBookmark,
  type PendingBookmarkChanges,
} from "../investigations/investigationDraft";
import { RecordingDebuggerDashboard } from "../dashboard/RecordingDebuggerDashboard";
import { recordingCatalogApi, type WellAssignmentDestination } from "./recordingCatalogApi";
import { RecordingsCatalogPanel } from "./RecordingsCatalogPanel";
import { TriageCatalogPanel } from "../triage/TriageCatalogPanel";
import { WellTriageWorkspace } from "../triage/WellTriageWorkspace";
import { ReportsWorkspace } from "../reports/ReportsWorkspace";
import type { WellTriageCache } from "../triage/WellTriagePanel";
import { AppSettingsPanel } from "../../app/AppSettingsPanel";
import { ProjectDashboard } from "../projects/ProjectDashboard";
import { projectApi } from "../projects/projectApi";
import { FirstInvestigationGuide } from "./FirstInvestigationGuide";
import { HitChangePanel } from "./HitChangePanel";
import { BreakpointHitPanel } from "./BreakpointHitPanel";
import { breakpointChannelIdsFor, hitChannelIds } from "./hitChange";
import {
  FIRST_INVESTIGATION_FILE,
  FIRST_INVESTIGATION_URL,
  firstInvestigationBreakpointRequest,
  firstInvestigationStep,
} from "./firstInvestigation";
import type { ProjectSummary } from "../projects/projectTypes";
import type { PaletteMode } from "@mui/material";
import { formatOpenInvestigationError } from "../investigations/formatOpenInvestigationError";
import { ApiError } from "../../shared/api/httpClient";
import { clearLastInvestigation, loadLastInvestigation } from "../investigations/investigationResumeStorage";
import { resolveSavedChannelIds } from "../investigations/resolveSavedChannelIds";
import { captureBookmarkChart } from "../investigations/bookmarkChartState";
import { useWorkspace } from "../../workspace/WorkspaceProvider";
import { saveResumeSequence, getResumeSequence } from "../dashboard/replayResumeStorage";
import type { InvestigationHit, InvestigationUiState } from "../investigations/investigationTypes";
import {
  axisPinsFromSavedLayout,
  type AxisPins,
} from "./chartAxisAssignment";
import type { AppSection } from "../../app/AppSidebar";

import { isCsvFile, recordingApi } from "./recordingApi";
import { investigationApi } from "../investigations/investigationApi";
import { analysisApi } from "../analysis/analysisApi";
import { replayApi, type BreakpointStopDetails } from "./replayApi";
import {
  breakpointApi,
  type Breakpoint,
  type BreakpointCoverage,
  type CompositeBreakpoint,
  type CreateBreakpointRequest,
  type CreateCompositeBreakpointRequest,
  type CreateMissingDataBreakpointRequest,
  type CreateTimelineBreakpointRequest,
} from "./breakpointApi";

import type { CreateSessionResponse, WellMatchResult } from "./recordingTypes";
import type { SessionState } from "./sessionTypes";
import type { ChannelExtent, ChannelMetadata } from "./channelMetadata";

interface PinnedBreakpointHit {
  sequence: number;
  breakpointId: string | null;
  channelId: string | null;
  label: string | null;
}

type PlaybackState = "stopped" | "playing" | "paused";

type SessionNavigationAction =
  | { kind: "open"; investigationId: string; projectId: string; destination?: "recordings" | "investigations" }
  | {
      kind: "import";
      result: CreateSessionResponse;
      destination?: "dashboard" | "recordings";
      initialSequence?: number | null;
      initialChannelName?: string;
      fromTriage?: boolean;
    };

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const SLIDING_WINDOW_STORAGE_KEY = "metricbreak-sliding-window";
const NEW_PROJECT_DESTINATION = "__new_project__";
const DRAFT_INVESTIGATION_LABEL = "Draft investigation";
const UNSAVED_INVESTIGATION_LABEL = "Unsaved investigation";
// Keep automatic analysis bounded for large/high-cadence recordings.
// Full scans are still available on demand.
const MAX_BACKGROUND_SCAN_VALUES = 1_000_000;

function readSlidingWindowEnabled(): boolean {
  try {
    return localStorage.getItem(SLIDING_WINDOW_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

interface RecordingDashboardProps {
  section: AppSection;
  onSelectSection: (section: AppSection) => void;
  deepLinkInvestigation?: {
    investigationId: string;
    projectId: string;
  } | null;
  onDeepLinkHandled?: () => void;
  onInvestigationOpened?: (
    investigationId: string,
    projectId: string,
  ) => void;
  themeMode?: PaletteMode;
  onToggleTheme?: () => void;
  tooltipsEnabled?: boolean;
  onToggleTooltips?: () => void;
}

export function RecordingDashboard({
  section,
  onSelectSection,
  deepLinkInvestigation = null,
  onDeepLinkHandled,
  onInvestigationOpened,
  themeMode = "light",
  onToggleTheme,
  tooltipsEnabled = true,
  onToggleTooltips,
}: RecordingDashboardProps) {
  const { domain, text: domainText } = useDomainPresentation();
  const [slidingWindow, setSlidingWindow] = useState(readSlidingWindowEnabled);
  const updateSlidingWindow = (enabled: boolean) => {
    setSlidingWindow(enabled);
    try {
      localStorage.setItem(SLIDING_WINDOW_STORAGE_KEY, String(enabled));
    } catch {
      // Keep the choice for this session when storage is unavailable.
    }
  };
  const {
    context,
    activeProject,
    projectListRevision,
    investigationRequest,
    setRecordingSession,
    setActiveInvestigation,
    activateProject: setActiveProject,
    setActiveProject: setWorkspaceProject,
    confirmProjectChange,
    registerProjectChangeGuard,
    notifyProjectsChanged,
    clearInvestigation,
    refreshProjectInvestigations,
    registerSaveRecordingAsProject,
  } = useWorkspace();
  const [session, setSession] = useState<SessionState | null>(
    null,
  );

  const [channels, setChannels] = useState<ChannelMetadata[]>(
    [],
  );

  const {
    selectedChannelIds, setSelectedChannelIds, axisPins, setAxisPins,
    effectiveRightAxisIds, setEffectiveRightAxisIds, setSeriesColors, valueSeriesColors,
    handleAxisPinChange, clearAllAxisPins, handleChannelSelectionChange,
  } = useRecordingChartChannels(channels);

  const [breakpoints, setBreakpoints] = useState<Breakpoint[]>(
    [],
  );

  const [compositeBreakpoints, setCompositeBreakpoints] = useState<CompositeBreakpoint[]>([]);
  const [breakpointCoverage, setBreakpointCoverage] = useState<BreakpointCoverage[]>([]);

  const [workspaceMode, setWorkspaceMode] = useState<TreatmentWorkspaceMode>("inspect");
  const inspectMode = domain === "frac" && workspaceMode === "inspect";
  const [inspectorRevealRequest, setInspectorRevealRequest] = useState(0);
  const [timelineScan, setTimelineScan] = useState<TimelineScanState | null>(null);
  const [backgroundScanSessionId, setBackgroundScanSessionId] = useState<string | null>(null);
  const revealInspector = () => setInspectorRevealRequest(value => value + 1);
  const enterDebug = () => {
    setWorkspaceMode("debug");
    revealInspector();
  };
  const [inspectorTab, setInspectorTab] =
    useState<InspectorTab>(0);
  const [retainedWorkspaceSessionId, setRetainedWorkspaceSessionId] = useState<string | null>(null);
  const workspaceSessionId = session?.sessionId ?? null;
  useEffect(() => {
    if (section === "recordings") setRetainedWorkspaceSessionId(workspaceSessionId);
  }, [section, workspaceSessionId]);

  const [recordingTimeline, setRecordingTimeline] =
    useState<RecordingTimeline | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);

  const [loading, setLoading] = useState(false);
  const [seeking, setSeeking] = useState(false);
  const [playbackState, setPlaybackState] = useState<PlaybackState>("stopped");
  // The cursor is shown on replay actions or explicit evidence navigation.
  const [replayCursorVisible, setReplayCursorVisible] = useState(false);
  const [chartNavigationEpoch, setChartNavigationEpoch] = useState(0);
  const [playbackBusy, setPlaybackBusy] = useState(false);
  const playbackEpochRef = useRef(0);
  const playbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playbackBusyRef = useRef(false);
  const playbackRunningRef = useRef(false);
  const playbackStateRef = useRef<PlaybackState>("stopped");
  const playbackSessionRef = useRef<string | null>(null);
  const scrubRef = useRef<{ sessionId: string; wasPlaying: boolean; pause: Promise<void> } | null>(null);


  const [breakpointBusy, setBreakpointBusy] = useState(false);

  const [loadError, setLoadError] = useState<string | null>(
    null,
  );

  const [breakpointError, setBreakpointError] = useState<
    string | null
  >(null);
  const [replaySearchNotice, setReplaySearchNotice] = useState<{ sessionId: string; message: string } | null>(null);

  const [importSuccess, setImportSuccess] = useState<
    string | null
  >(null);

  const [quickOpenNotice, setQuickOpenNotice] = useState<{ sessionId: string; warnings: string[]; match: WellMatchResult | null } | null>(null);
  const [autoSaveProjectImport, setAutoSaveProjectImport] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [bulkImportNotice, setBulkImportNotice] = useState<BulkImportSummary | null>(null);
  const [bulkDestinationBusy, setBulkDestinationBusy] = useState(false);
  const [catalogEpoch, setCatalogEpoch] = useState(0);
  const [wizardFile, setWizardFile] = useState<File | null>(null);
  const [wizardConfirmTimestamp, setWizardConfirmTimestamp] = useState(false);
  const [wizardSessionId, setWizardSessionId] = useState<string | null>(null);
  const pendingWizardRef = useRef<{
    file: File | null;
    confirmTimestamp: boolean;
  } | null>(null);
  const pendingSampleRef = useRef(false);
  const launchSampleRef = useRef<() => Promise<void>>(async () => {});
  const requestCsvWizardRef = useRef<
    (file: File | null, confirmTimestamp: boolean) => void
  >(() => {});
  const [saveInvestigationOpen, setSaveInvestigationOpen] = useState(false);
  const [saveInvestigationBusy, setSaveInvestigationBusy] = useState(false);
  const [saveInvestigationError, setSaveInvestigationError] = useState<string | null>(null);
  const [saveInvestigationName, setSaveInvestigationName] = useState("");
  const [saveInvestigationDescription, setSaveInvestigationDescription] = useState("");
  const [saveInvestigationProjectId, setSaveInvestigationProjectId] = useState("");
  const [saveInvestigationProjects, setSaveInvestigationProjects] = useState<ProjectSummary[]>([]);
  const [saveNewProjectName, setSaveNewProjectName] = useState("");
  const [firstInvestigationGuide, setFirstInvestigationGuide] = useState(false);
  const [importGuideSessionId, setImportGuideSessionId] = useState<string | null>(null);
  const [initialScanSessionId, setInitialScanSessionId] = useState<string | null>(null);
  const clearInitialScan = useCallback(() => {
    setInitialScanSessionId(null);
    setBackgroundScanSessionId(null);
  }, []);
  const [mustangDemoOpen, setMustangDemoOpen] = useState(false);
  const [sampleRecordingBusy, setSampleRecordingBusy] = useState(false);
  const [draftMode, setDraftMode] = useState(false);
  const [draftBookmarks, setDraftBookmarks] = useState<DraftBookmark[]>([]);
  const [bookmarkEdits, setBookmarkEdits] = useState<Record<string, BookmarkEdit>>({});
  const [deletedBookmarkIds, setDeletedBookmarkIds] = useState<string[]>([]);
  const [investigationNotes, setInvestigationNotes] = useState("");
  const [investigationNameDraft, setInvestigationNameDraft] = useState<string | null>(null);
  const investigationName = investigationNameDraft ?? context.investigationName ?? suggestedInvestigationName(session?.recordingName ?? null);
  const [savedProjectId, setSavedProjectId] = useState<string | null>(null);
  const savedNotesRef = useRef("");
  const breakpointBaselineRef = useRef<string | null>(null);
  const persistedInvestigationIdRef = useRef<string | null>(null);
  const continueAfterSaveRef = useRef(false);

  const [breakpointDialogOpen, setBreakpointDialogOpen] =
    useState(false);
  const [breakpointDraft, setBreakpointDraft] =
    useState<BreakpointDialogDraft | null>(null);
  const [focusedBreakpointId, setFocusedBreakpointId] =
    useState<string | null>(null);

  const [bookmarkRevision, setBookmarkRevision] = useState(0);
  const [investigationSetupHint, setInvestigationSetupHint] = useState<string | null>(null);
  const [bookmarkSnackOpen, setBookmarkSnackOpen] = useState(false);
  const [bookmarkSnackMessage, setBookmarkSnackMessage] = useState("");
  const {
    viewportFocusRequestId, viewportFocusSequence, viewportFocusRange, restoreChartViewportRequestId,
    restoreChartViewport, focusViewport, restoreViewport, resetViewport, readViewport,
    retainViewport, registerChartViewportReader,
  } = useRecordingChartViewport();

  const investigationUiBaselineRef = useRef<{
    investigationId: string;
    snapshot: string;
  } | null>(null);

  const snapshotInvestigationUiState = (uiState: InvestigationUiState) =>
    JSON.stringify({
      selectedChannelIds: uiState.selectedChannelIds ?? [],
      rightAxisChannelIds: uiState.rightAxisChannelIds ?? [],
      axisPins: uiState.axisPins ?? {},
      chartViewport: uiState.chartViewport ?? null,
    });
  const [breakpointHitsRefreshKey, setBreakpointHitsRefreshKey] = useState(0);
  const [breakpointHit, setBreakpointHit] = useState<PinnedBreakpointHit | null>(null);
  const pinnedHitChannelIds = breakpointHit ? hitChannelIds(
    breakpointHit.channelId,
    breakpointChannelIdsFor(breakpointHit.breakpointId, breakpoints, compositeBreakpoints),
  ) : [];
  const hiddenHitChannels = channels.filter(channel =>
    pinnedHitChannelIds.includes(channel.channelId) && !selectedChannelIds.includes(channel.channelId));

  // Dismiss only the notification; the hit remains available to saved evidence.
  const [breakpointHitDismissed, setBreakpointHitDismissed] = useState(false);

  const [compositeDialogOpen, setCompositeDialogOpen] = useState(false);
  const [channelExtents, setChannelExtents] = useState<Record<string, ChannelExtent>>({});
  const channelExtentsSessionRef = useRef<string | null>(null);

  const channelsRef = useRef<ChannelMetadata[]>([]);
  channelsRef.current = channels;
  const loadedSessionIdRef = useRef<string | null>(null);
  const bookmarkRequestRef = useRef(0);
  const [anomalyBookmark, setAnomalyBookmark] = useState<{ sessionId: string; sequence: number; timestamp: string; title: string; channelId: string | null } | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);

  const loadVersionRef = useRef(0);
  const mountedRef = useRef(true);
  const pendingSessionNavRef = useRef<SessionNavigationAction | null>(null);
  const pendingProjectChangeRef = useRef<((allowed: boolean) => void) | null>(null);
  const finishProjectChange = (allowed: boolean) => {
    const finish = pendingProjectChangeRef.current;
    pendingProjectChangeRef.current = null;
    finish?.(allowed);
  };
  const abandonPendingNavigation = () => {
    finishProjectChange(false);
    const pending = pendingSessionNavRef.current;
    pendingSessionNavRef.current = null;
    if (pending?.kind === "import")
      void releaseUnadoptedSession(pending.result.sessionId, activeSessionIdRef.current);
  };

  // Retain the session while the user reads charts, notes, or other tabs.
  const leaseSessionId = session?.sessionId;
  useEffect(() => leaseSessionId ? maintainReplaySessionLease(leaseSessionId) : undefined, [leaseSessionId]);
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

  useEffect(() => {
    mountedRef.current = true;
    // Capture the mutable epoch container, not its numeric value.
    const playbackEpoch = playbackEpochRef;
    return () => {
      mountedRef.current = false;
      pendingProjectChangeRef.current?.(false);
      pendingProjectChangeRef.current = null;
      const pending = pendingSessionNavRef.current;
      pendingSessionNavRef.current = null;
      if (pending?.kind === "import")
        void releaseUnadoptedSession(pending.result.sessionId, activeSessionIdRef.current);
      ++playbackEpoch.current;
      if (playbackTimerRef.current !== null) {
        clearTimeout(playbackTimerRef.current);
        playbackTimerRef.current = null;
      }
    };
  }, []);

  const seenInvestigationRequestRef = useRef(0);
  const [trackedProjectId, setTrackedProjectId] = useState(context.projectId ?? null);
  const [sessionDropTick, setSessionDropTick] = useState(0);
  const activeProjectId = context.projectId ?? null;
  const currentProjectIdRef = useRef(activeProjectId);
  currentProjectIdRef.current = activeProjectId;
  if (trackedProjectId !== activeProjectId) {
    setTrackedProjectId(activeProjectId);
    const localSessionId = session?.sessionId;
    if (localSessionId && context.sessionId !== localSessionId) {
      setSessionDropTick((tick) => tick + 1);
      setPlaybackState("stopped");
      setSession(null);
      setDraftMode(false);
      setDraftBookmarks([]);
      setBookmarkEdits({});
      setDeletedBookmarkIds([]);
      setInvestigationNotes("");
      setInvestigationNameDraft(null);
      setSavedProjectId(null);
      breakpointBaselineRef.current = null;
      savedNotesRef.current = "";
      persistedInvestigationIdRef.current = null;
      setBreakpointHit(null);
      setBreakpointHitDismissed(false);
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
    if (sessionDropTick === 0) return;
    cancelLocalPlayback();
    playbackSessionRef.current = null;
    playbackStateRef.current = "stopped";
    loadVersionRef.current += 1;
    const pending = pendingSessionNavRef.current;
    pendingSessionNavRef.current = null;
    if (pending?.kind === "import")
      void releaseUnadoptedSession(pending.result.sessionId, activeSessionIdRef.current);
    pendingWizardRef.current = null;
    pendingSampleRef.current = false;
    setSessionNavDiscardOpen(false);
    setLoading(false);
    loadedSessionIdRef.current = null;
    activeSessionIdRef.current = null;
  }, [sessionDropTick]);

  const previousWatchSample = usePreviousWatchSample(
    session?.sessionId,
    session?.currentSample ?? null,
    inspectorTab === 2,
  );

  const resumeRecordingId = session?.recordingId;
  const resumeSequence = session?.currentSample?.sequence;
  useEffect(() => {
    if (!resumeRecordingId || resumeSequence == null) return;
    saveResumeSequence(resumeRecordingId, resumeSequence);
  }, [resumeRecordingId, resumeSequence]);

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
        if (!cancelled) setBreakpointCoverage(response.coverages ?? []);
      })
      .catch(() => {
        if (!cancelled) setBreakpointCoverage([]);
      });

    return () => {
      cancelled = true;
    };
  }, [session?.sessionId, breakpointCoverageKey]);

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
    if (!breakpointDialogOpen && !compositeDialogOpen) return;
    const sessionId = session?.sessionId;
    const sampleCount = session?.sampleCount ?? 0;
    if (!sessionId || sampleCount < 1) return;
    if (channelExtentsSessionRef.current === sessionId) return;

    channelExtentsSessionRef.current = sessionId;
    let cancelled = false;
    let settled = false;
    void analysisApi.getWindow(sessionId, 0, sampleCount - 1)
      .then((analysis) => {
        if (cancelled) return;
        settled = true;
        const extents: Record<string, ChannelExtent> = {};
        for (const channel of analysis.channels) {
          if (channel.minimum == null || channel.maximum == null) continue;
          if (!Number.isFinite(channel.minimum) || !Number.isFinite(channel.maximum)) continue;
          extents[channel.channelId] = {
            minimum: channel.minimum,
            maximum: channel.maximum,
          };
        }
        setChannelExtents(extents);
      })
      .catch(() => {
        if (cancelled) return;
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

  const loadRecording = async (
    sessionId: string,
    options?: { selectChannels?: "default" | "none"; resumeCursor?: boolean; initialSequence?: number | null; initialChannelName?: string; version?: number; sourceProjectId?: string | null; destinationProjectId?: string | null; leaveWell?: boolean; numericDefaults?: boolean },
  ): Promise<ChannelMetadata[] | null> => {
    const version = options?.version ?? ++loadVersionRef.current;
    const sourceProjectId = options?.sourceProjectId === undefined ? activeProjectId : options.sourceProjectId;
    const isCurrent = () => mountedRef.current && version === loadVersionRef.current &&
      (sourceProjectId === currentProjectIdRef.current || options?.destinationProjectId === currentProjectIdRef.current);
    if (!isCurrent()) {
      void releaseUnadoptedSession(sessionId, activeSessionIdRef.current);
      return null;
    }
    let adopted = false;
    cancelLocalPlayback();
    playbackSessionRef.current = null;
    playbackStateRef.current = "stopped";
    setPlaybackState("stopped");
    setLoading(true);
    setLoadError(null);
    setBreakpointError(null);

    try {
      const [initialSession, loadedChannels, loadedBreakpoints] =
        await Promise.all([
          recordingApi.getSession(sessionId),
          recordingApi.getChannels(sessionId),
          breakpointApi.list(sessionId),
        ]);

      let loadedSession = initialSession;
      if (!isCurrent()) {
        return null;
      }

      if (loadedSession.sessionId !== sessionId) throw new Error("Unexpected replay session identity.");
      const isSameSession =
        loadedSessionIdRef.current === loadedSession.sessionId;

      // Prepare the replacement (including initial cursor) before publishing
      // it. A failed seek must not discard the still-usable old recording.
      const explicitSequence = options?.initialSequence != null;
      if (!isSameSession || explicitSequence) {
        const resumeSequence = options?.initialSequence ??
          (options?.resumeCursor !== false ? getResumeSequence(loadedSession.recordingId) : null);
        if (options?.initialSequence != null && (!Number.isSafeInteger(options.initialSequence)
            || options.initialSequence < 0 || options.initialSequence >= loadedSession.sampleCount))
          throw new Error(domainText("Initial sequence is outside the recording."));
        if (resumeSequence !== null && resumeSequence >= 0
          && resumeSequence < loadedSession.sampleCount
          && resumeSequence !== loadedSession.currentSample.sequence) {
          const seekResult = await replayApi.seek(sessionId, resumeSequence);
          loadedSession = seekResult.session;
        }
        if (!isCurrent()) return null;
        if (loadedSession.sessionId !== sessionId) throw new Error("Unexpected replay session identity.");
        if (explicitSequence && loadedSession.currentSample.sequence !== options?.initialSequence)
          throw new Error("Unable to seek to the requested evidence sample.");
        setReplayCursorVisible(explicitSequence);
      }

      // Prepare the replacement before leaving the active well.
      if (options?.leaveWell && sourceProjectId) {
        await projectApi.closeProject(sourceProjectId);
        if (!isCurrent()) return null;
        setWorkspaceProject(null, { keepSession: true });
      }

      activeSessionIdRef.current = loadedSession.sessionId;
      adopted = true;

      setSession(loadedSession);
      setRecordingSession(
        loadedSession.sessionId,
        loadedSession.recordingId,
        loadedSession.recordingName,
      );
      if (!isSameSession) {
        clearInvestigation();
        setDraftMode(false);
        setQuickOpenNotice(null);
        setWorkspaceMode(options?.initialSequence != null || options?.resumeCursor === false ? "debug" : "inspect");
        setTimelineScan(null);
        setInitialScanSessionId(null);
        // Background scan starts only once the replay workspace is mounted.
        // Saved investigations and exact triage evidence use their own context.
        setBackgroundScanSessionId(domain === "frac" && options?.selectChannels !== "none" &&
          options?.initialSequence == null && options?.resumeCursor !== false &&
          loadedSession.sampleCount * loadedChannels.length <= MAX_BACKGROUND_SCAN_VALUES ? sessionId : null);
        setDraftBookmarks([]);
        setBookmarkEdits({});
        setDeletedBookmarkIds([]);
        setInvestigationNotes("");
        setInvestigationNameDraft(null);
        setSavedProjectId(null);
        savedNotesRef.current = "";
        breakpointBaselineRef.current = snapshotBreakpoints(
          loadedBreakpoints.breakpoints,
          loadedBreakpoints.compositeBreakpoints ?? [],
        );
        persistedInvestigationIdRef.current = null;
        continueAfterSaveRef.current = false;
      }
      setChannels(loadedChannels);
      setBreakpoints(loadedBreakpoints.breakpoints);
      setCompositeBreakpoints(loadedBreakpoints.compositeBreakpoints ?? []);
      setBreakpointHitsRefreshKey((value) => value + 1);

      const evidenceName = options?.initialChannelName?.trim().toLowerCase();
      const evidenceId = evidenceName
        ? loadedChannels.find(channel => channel.name.trim().toLowerCase() === evidenceName)?.channelId
        : undefined;
      setSelectedChannelIds((current) => {
        const includeEvidence = (ids: string[]) => evidenceId && !ids.includes(evidenceId) ? [...ids, evidenceId] : ids;
        if (!isSameSession) {
          if (options?.selectChannels === "none") return [];
          return includeEvidence((options?.numericDefaults
            ? loadedChannels.filter(channel => channel.valueType === undefined || channel.valueType === "Numeric")
            : loadedChannels)
            .slice(0, 3)
            .map((channel) => channel.channelId));
        }

        const availableIds = new Set(
          loadedChannels.map((channel) => channel.channelId),
        );

        return includeEvidence(current.filter((id) => availableIds.has(id)));
      });

      if (!isSameSession) {
        setInspectorTab(0);
        setBreakpointDialogOpen(false);
        setCompositeDialogOpen(false);
        setAxisPins({});
        setEffectiveRightAxisIds([]);
      }

      loadedSessionIdRef.current = loadedSession.sessionId;

      if (!isSameSession) {
        setBreakpointHit(null);
        setBreakpointHitDismissed(false);
      }

      console.debug("Recording loaded:", {
        sessionId: loadedSession.sessionId,
        sampleCount: loadedSession.sampleCount,
        channelCount: loadedChannels.length,
        breakpointCount: loadedBreakpoints.breakpoints.length +
          (loadedBreakpoints.compositeBreakpoints?.length ?? 0),
      });

      return loadedChannels;
    } catch (error) {
      if (isCurrent()) {
        setLoadError(
          errorMessage(error, domainText("Unable to load recording.")),
        );
      }

      return null;
    } finally {
      if (!adopted) void releaseUnadoptedSession(sessionId, activeSessionIdRef.current);
      if (version === loadVersionRef.current) {
        setLoading(false);
      }
    }
  };

  const [sessionNavDiscardOpen, setSessionNavDiscardOpen] = useState(false);
  const [returnToTriage, setReturnToTriage] = useState(false);
  const [wellTriageCache, setWellTriageCache] = useState<WellTriageCache | null>(null);
  const [wellTriageTab, setWellTriageTab] = useState(0);
  useEffect(() => { setWellTriageCache(null); setWellTriageTab(0); }, [activeProjectId]);
  const [showWellCatalog, setShowWellCatalog] = useState(false);
  const [timelineTab, setTimelineTab] = useState<"events" | "stages">("events");
  useEffect(() => { setShowWellCatalog(false); setReturnToTriage(false); }, [activeProjectId]);

  const executeImportSuccess = async (
    result: CreateSessionResponse,
    destination: "dashboard" | "recordings" = "dashboard",
    options?: { initialSequence?: number | null; initialChannelName?: string },
  ) => {
    setImportSuccess(null);

    const loaded = await loadRecording(result.sessionId, {
      resumeCursor: options?.initialSequence == null,
      initialSequence: options?.initialSequence,
      initialChannelName: options?.initialChannelName,
      sourceProjectId: currentProjectIdRef.current,
    });

    if (loaded && activeSessionIdRef.current === result.sessionId) {
      // A recording can be investigated without project ownership. Preserve
      // the existing convenience for project-based imports, but do not turn
      // an ad hoc import into an implicit project save.
      if (currentProjectIdRef.current) setAutoSaveProjectImport(result.sessionId);
      setImportSuccess(domainText("Recording imported successfully."));
      if (options?.initialSequence != null) {
        // Evidence navigation owns its viewport, not the previous recording's
        // zoom, stage, manual page or saved investigation restore request.
        resetViewport();
        setWorkspaceMode("debug");
        setBackgroundScanSessionId(null);
        setChartNavigationEpoch(value => value + 1);
        setInspectorTab(0);
        setReplayCursorVisible(true);
      }
      setShowWellCatalog(false);
      onSelectSection(destination);
    }
  };

  const runSessionNavigation = async (action: SessionNavigationAction) => {
    setReturnToTriage(action.kind === "import" && action.fromTriage === true);
    if (action.kind === "open") {
      await executeOpenInvestigation(action.investigationId, action.projectId, action.destination);
      return;
    }
    await executeImportSuccess(
      action.result,
      action.destination ?? "dashboard",
      { initialSequence: action.initialSequence ?? null, initialChannelName: action.initialChannelName },
    );
  };

  const requestSessionNavigation = (action: SessionNavigationAction) => {
    // A catalog/triage response can arrive after its initiating project changes.
    if (!mountedRef.current || activeProjectId !== currentProjectIdRef.current) {
      if (action.kind === "import")
        void releaseUnadoptedSession(action.result.sessionId, activeSessionIdRef.current);
      return;
    }
    if (hasUnsavedInvestigationWork()) {
      const previous = pendingSessionNavRef.current;
      if (previous?.kind === "import" && (action.kind !== "import" || action.result.sessionId !== previous.result.sessionId))
        void releaseUnadoptedSession(previous.result.sessionId, activeSessionIdRef.current);
      pendingSessionNavRef.current = action;
      setSessionNavDiscardOpen(true);
      return;
    }
    void runSessionNavigation(action);
  };

  const handleImportSuccess = (result: CreateSessionResponse) => {
    requestSessionNavigation({ kind: "import", result, destination: domain === "frac" ? "recordings" : "dashboard" });
  };

  const handleTriageOpen = (
    result: CreateSessionResponse,
    initialSequence: number | null,
    initialChannelName?: string,
  ) => {
    requestSessionNavigation({
      kind: "import",
      result,
      destination: "recordings",
      initialSequence,
      initialChannelName,
      fromTriage: true,
    });
  };

  const handleRefresh = async () => {
    if (
      !session ||
      loading ||
      seeking ||
      breakpointInProgressRef.current
    ) {
      return;
    }

    await loadRecording(session.sessionId);
  };

  // --------------------------------------------------
  // Replay operations
  // --------------------------------------------------

  const executeReplay = async (
    operation: (sessionId: string) => Promise<SessionState>,
    fallbackError: string,
  ): Promise<SessionState | null> => {
    if (
      !session ||
      seekInProgressRef.current ||
      breakpointInProgressRef.current ||
      loading
    ) {
      return null;
    }

    const sessionId = session.sessionId;

    seekInProgressRef.current = true;
    setSeeking(true);
    setLoadError(null);
    setReplaySearchNotice(null);

    try {
      const updatedSession = await operation(sessionId);

      setSession((current) =>
        current?.sessionId === sessionId
          ? updatedSession
          : current,
      );
      return updatedSession;
    } catch (error) {
      if (activeSessionIdRef.current === sessionId) {
        setLoadError(errorMessage(error, fallbackError));
      }
      return null;
    } finally {
      seekInProgressRef.current = false;
      setSeeking(false);
    }
  };

  const handleStepForward = async () => {
    setReplayCursorVisible(true);
    await executeReplay(
      async (sessionId) =>
        (await replayApi.stepForward(sessionId)).session,
      "Unable to step forward.",
    );
  };

  const handleStepBackward = async () => {
    setReplayCursorVisible(true);
    await executeReplay(
      async (sessionId) =>
        (await replayApi.stepBackward(sessionId)).session,
      "Unable to step backward.",
    );
  };

  const revealChannel = (channelId?: string | null) => {
    if (channelId && channelsRef.current.some(channel => channel.channelId === channelId) &&
        !selectedChannelIds.includes(channelId)) {
      handleChannelSelectionChange([...selectedChannelIds, channelId]);
    }
  };

  const rememberBreakpointStop = (stop: BreakpointStopDetails | null | undefined) => {
    if (!stop) return;
    const hit = stop.hits?.[0];
    const label = (() => {
      if (!hit) return null;
      if (hit.operator === "TimelineEvent" || hit.operator === "TimelineStage") {
        const kind = hit.operator === "TimelineStage" ? "Stage" : "Event";
        return `${kind} ${hit.observedText?.trim() || "Any"}`;
      }
      if (hit.operator === "FrozenRow") return `Row unchanged > ${hit.threshold}s`;
      const channelName = channelsRef.current.find((channel) => channel.channelId === hit.channelId)?.name;
      return [channelName, hit.operator, hit.threshold]
        .filter((part) => part !== null && part !== undefined && part !== "")
        .join(" ");
    })();
    setBreakpointHit({
      sequence: stop.sequence,
      breakpointId: hit?.breakpointId ?? null,
      channelId: hit?.channelId ?? null,
      label,
    });
    setBreakpointHitDismissed(false);
    setInspectorTab(2);
    setBookmarkSnackOpen(false);
    // A replay stop is not an explicit chart navigation request.
  };

  const handleReset = async () => {
    const updated = await executeReplay(
      async (sessionId) =>
        (await replayApi.reset(sessionId)).session,
      "Unable to reset replay.",
    );
    if (updated && activeSessionIdRef.current === updated.sessionId) {
      setBreakpointHit(null);
      setBreakpointHitDismissed(false);
    }
    return updated;
  };

  // Chart click-to-seek uses the same playback-aware transaction as dragging.
  // A running recording resumes from the selected sample; a paused or stopped
  // recording stays in its previous playback state.
  const handleSeek = async (sequence: number, channelId?: string, resumePlayback = true, range?: { startSequence: number; endSequence: number }) => {
    if (!session || scrubRef.current || seekInProgressRef.current ||
        playbackBusyRef.current || breakpointInProgressRef.current || loading) {
      return;
    }

    setReplayCursorVisible(true);
    handleScrubStart(resumePlayback);
    const succeeded = await handleScrubEnd(sequence);
    if (succeeded && activeSessionIdRef.current === session.sessionId && !resumePlayback) {
      revealChannel(channelId);
      focusViewport(sequence, range);
    }
  };

  const handleNavigateToSample = (sequence: number, channelId?: string) => handleSeek(sequence, channelId, false);

  const handleContinue = async () => {
    setReplayCursorVisible(true);
    const startSequence = session?.currentSample?.sequence ?? 0;
    await executeReplay(async (sessionId) => {
      const response = await replayApi.continue(sessionId);
      if (activeSessionIdRef.current !== sessionId) return response.session;

      if (!response.executed) {
        setReplaySearchNotice({ sessionId, message: "No enabled breakpoints. Add or enable a breakpoint to find a hit." });
      } else if (response.hitBreakpoint) {
        rememberBreakpointStop(response.stop);
      } else if (response.reachedEndOfRecording) {
        setReplaySearchNotice({
          sessionId,
          message: `No enabled breakpoint matched after sample ${startSequence.toLocaleString()}. Reached the end of the recording.`,
        });
      } else {
        setReplaySearchNotice({ sessionId, message: "The search stopped without a breakpoint hit." });
      }

      return response.session;
    }, "Unable to find the next breakpoint hit.");
  };

  const handleChangeNavigation = async (
    channelId: string,
    direction: "next" | "previous",
  ) => {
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

  const handlePlay = async (resumeSession?: SessionState) => {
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
    setReplaySearchNotice(null);

    try {
      const { generation } = await replayApi.startPlayback(sessionId);
      if (epoch !== playbackEpochRef.current ||
          activeSessionIdRef.current !== sessionId) return;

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
       let recordingStartNs: bigint | null = null;
       let cache = new Map<number, bigint>();
       let cacheStart = -1;
       let cacheEnd = -1;

       const timestampAt = async (sequence: number): Promise<bigint> => {
         if (sequence < cacheStart || sequence >= cacheEnd || !cache.has(sequence)) {
           const start = Math.max(0, sequence - 1);
           const result = await recordingApi.getSamples(sessionId, start, fetchSize);
           if (epoch !== playbackEpochRef.current) throw new Error("Playback cancelled.");
           cache = new Map(result.samples.map(sample => [
             sample.sequence, BigInt(sample.timestampNanoseconds),
           ]));
           cacheStart = start;
           cacheEnd = start + fetchSize;
         }
         const timestamp = cache.get(sequence);
         if (timestamp === undefined) throw new Error(`Recorded sample ${sequence} was not found.`);
         return timestamp;
       };

       const advance = async (current: SessionState): Promise<void> => {
          console.log("PLAYBACK TICK", {
            epoch,
            currentEpoch: playbackEpochRef.current,
            sequence: current.currentSample?.sequence,
            running: playbackRunningRef.current,
          });

         if (epoch !== playbackEpochRef.current) return;
         try {
           const sequence = current.currentSample?.sequence ?? 0;
           if (recordingStartNs === null) {
             recordingStartNs = await timestampAt(sequence);
           }
           if (epoch !== playbackEpochRef.current) return;

           // Compare relative nanoseconds using BigInt to avoid precision loss
           // for absolute timestamps. Milliseconds are sufficient for timers.
           const elapsedMs = performance.now() - clockStartMs;
           const dueNs = recordingStartNs + BigInt(Math.floor(elapsedMs * 1_000_000));
           let count = 0;
           let nextTimestamp: bigint | null = null;
           const lastSequence = current.sampleCount - 1;

           while (count < maxBatch && sequence + count < lastSequence) {
             const timestamp = await timestampAt(sequence + count + 1);
             if (epoch !== playbackEpochRef.current) return;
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
              delaySeconds:
                nextTimestamp !== null
                  ? Number((nextTimestamp - dueNs) / 1_000_000n) / 1000
                  : null,
            });
             if (sequence >= lastSequence) {
               playbackRunningRef.current = false;
               playbackStateRef.current = "stopped";
               setPlaybackState("stopped");
               return;
             }
             if (nextTimestamp === null) nextTimestamp = await timestampAt(sequence + 1);
             if (epoch !== playbackEpochRef.current) return;
             const remainingNs = nextTimestamp - dueNs;
             const delayMs = remainingNs > 0n ? Number(remainingNs / 1_000_000n) : 0;
             const scheduledDelay = Math.max(
              1,
              Math.min(delayMs, 2_147_483_647)
            );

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
               activeSessionIdRef.current !== sessionId) return;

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
         } catch (error) {
           if (epoch !== playbackEpochRef.current) return;
           cancelLocalPlayback();
           playbackStateRef.current = "paused";
           setPlaybackState("paused");
           setLoadError(errorMessage(error, "Unable to advance playback."));
         }
       };

      void advance(targetSession);    } catch (error) {
      if (epoch === playbackEpochRef.current) {
        playbackStateRef.current = "stopped";
        setPlaybackState("stopped");
        setLoadError(errorMessage(error, "Unable to start playback."));
      }
    } finally {
      playbackBusyRef.current = false;
      setPlaybackBusy(false);
    }
  };

  const handlePause = async () => {
    if (!session || !playbackRunningRef.current || playbackBusyRef.current) return;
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
    } catch (error) {
      if (activeSessionIdRef.current === sessionId)
        setLoadError(errorMessage(error, "Unable to pause playback."));
    } finally {
      playbackBusyRef.current = false;
      setPlaybackBusy(false);
    }
  };

  const handleStop = async () => {
    if (!session || playbackBusyRef.current) return;
    const sessionId = session.sessionId;
    cancelLocalPlayback();
    playbackBusyRef.current = true;
    setPlaybackBusy(true);
    setReplaySearchNotice(null);
    try {
      const updated = await replayApi.stopPlayback(sessionId);
      if (activeSessionIdRef.current === sessionId) {
        setSession(updated);
        setBreakpointHit(null);
        setBreakpointHitDismissed(false);
        playbackStateRef.current = "stopped";
        setPlaybackState("stopped");
      }
    } catch (error) {
      if (activeSessionIdRef.current === sessionId)
        setLoadError(errorMessage(error, "Unable to stop playback."));
    } finally {
      playbackBusyRef.current = false;
      setPlaybackBusy(false);
    }
  };

  // Scrubbing is a transaction: cancel local scheduling, invalidate the old
  // backend generation, seek once on release, then resume only if playing.
  const handleScrubStart = (resumePlayback = true) => {
    if (!session || scrubRef.current) return;
    const sessionId = session.sessionId;
    const wasPlaying = playbackRunningRef.current;
    setReplaySearchNotice(null);
    cancelLocalPlayback();
    if (wasPlaying) {
      playbackStateRef.current = "paused";
      setPlaybackState("paused");
    }
    // The backend pause is serialized before seek, even if release is immediate.
    const pause = wasPlaying
      ? replayApi.pausePlayback(sessionId).then(() => undefined)
      : Promise.resolve();
    scrubRef.current = { sessionId, wasPlaying: wasPlaying && resumePlayback, pause };
  };

  const handleScrubEnd = async (sequence: number) => {
    const scrub = scrubRef.current;
    if (!scrub) return false;
    scrubRef.current = null;
    let resumed = false;
    playbackBusyRef.current = true;
    seekInProgressRef.current = true;
    setPlaybackBusy(true);
    setSeeking(true);
    try {
      await scrub.pause;
      if (activeSessionIdRef.current !== scrub.sessionId) return false;
      const result = await replayApi.seek(scrub.sessionId, sequence);
      if (activeSessionIdRef.current !== scrub.sessionId) return false;
      setSession(result.session);
      // Keep stopped/paused semantics if the recording wasn't playing.
      if (!scrub.wasPlaying) return true;
      playbackBusyRef.current = false;
      seekInProgressRef.current = false;
      setPlaybackBusy(false);
      setSeeking(false);
      await handlePlay(result.session);
      resumed = true;
      return true;
    } catch (error) {
      if (activeSessionIdRef.current === scrub.sessionId) {
        setLoadError(errorMessage(error, domainText("Unable to scrub recording.")));
        playbackStateRef.current = "paused";
        setPlaybackState("paused");
      }
      return false;
    } finally {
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

  const refreshBreakpoints = async (sessionId: string) => {
    const response = await breakpointApi.list(sessionId);

    if (activeSessionIdRef.current === sessionId) {
      setBreakpoints(response.breakpoints);
      setBreakpointHitsRefreshKey((value) => value + 1);
      setCompositeBreakpoints(response.compositeBreakpoints ?? []);
    }
  };

  const executeBreakpointMutation = async (
    mutation: (sessionId: string) => Promise<void>,
  ) => {
    if (breakpointDraft?.sourceSessionId && (!session || breakpointDraft.sourceSessionId !== session.sessionId)) {
      setBreakpointError(domainText("This proposal belongs to a previous session. Cancel and select a finding in the current recording."));
      return false;
    }
    if (
      !session ||
      loading ||
      seeking ||
      breakpointInProgressRef.current
    ) {
      return false;
    }

    const sessionId = session.sessionId;

    breakpointInProgressRef.current = true;
    setBreakpointBusy(true);
    setBreakpointError(null);
    setReplaySearchNotice(null);

    try {
      await mutation(sessionId);
      await refreshBreakpoints(sessionId);

      return true;
    } catch (error) {
      if (activeSessionIdRef.current === sessionId) {
        setBreakpointError(
          errorMessage(error, "Breakpoint operation failed."),
        );
      }

      return false;
    } finally {
      breakpointInProgressRef.current = false;
      setBreakpointBusy(false);
    }
  };

  const handleRunToBreakpoint = async (
    breakpointId: string,
    direction: "forward" | "backward",
  ) => {
    setReplayCursorVisible(true);
    await executeReplay(async (sessionId) => {
      const response = await breakpointApi.runTo(sessionId, breakpointId, direction);
      if (activeSessionIdRef.current !== sessionId) return response.session;
      setFocusedBreakpointId(breakpointId);
      if (response.hitBreakpoint) {
        rememberBreakpointStop(response.stop);
      } else {
        setInspectorTab(1);
      }
      if (!response.hitBreakpoint) {
        setBreakpointError(
          direction === "forward"
            ? "No later occurrences for this breakpoint."
            : "No earlier occurrences for this breakpoint.",
        );
      } else {
        setBreakpointError(null);
      }
      return response.session;
    }, "Unable to navigate to breakpoint occurrence.");
  };

  const handleOpenBreakpointDialog = (draft: BreakpointDialogDraft) => {
    enterDebug();
    setBreakpointDraft(draft);
    setBreakpointDialogOpen(true);
    setInspectorTab(1);
  };

  const handleCreateBreakpoint = async (
    request: CreateBreakpointRequest,
    options?: { jumpToNext?: boolean; breakpointId?: string },
  ) => {
    let createdBreakpointId: string | null = null;
    const succeeded = await executeBreakpointMutation(
      async (sessionId) => {
        const created = options?.breakpointId
          ? await breakpointApi.update(sessionId, options.breakpointId, request)
          : await breakpointApi.create(sessionId, request);
        createdBreakpointId = created.breakpointId;
      },
    );

    if (succeeded && (!breakpointDraft?.sourceSessionId || activeSessionIdRef.current === breakpointDraft.sourceSessionId)) {
      setBreakpointDialogOpen(false);
      if (breakpointDraft?.sourceSessionId) {
        setBookmarkSnackMessage("Breakpoint created.");
        setBookmarkSnackOpen(true);
      } else setInspectorTab(1);
      setBreakpointDraft(null);
      if (createdBreakpointId) {
        setFocusedBreakpointId(createdBreakpointId);
        if (options?.jumpToNext) {
          await handleRunToBreakpoint(createdBreakpointId, "forward");
        }
      }
    }
  };

  const handleCreateFrozenRowBreakpoint = async (minimumSeconds: number) => {
    const succeeded = await executeBreakpointMutation(async (sessionId) => {
      const created = await breakpointApi.createFrozenRow(sessionId, minimumSeconds);
      setFocusedBreakpointId(created.breakpointId);
    });

    if (succeeded) {
      setBreakpointDialogOpen(false);
      setBreakpointDraft(null);
      setInspectorTab(1);
    }
  };

  const handleCreateMissingDataBreakpoint = async (
    request: CreateMissingDataBreakpointRequest,
  ) => {
    let createdBreakpointId: string | null = null;
    const succeeded = await executeBreakpointMutation(
      async (sessionId) => {
        const created = await breakpointApi.createMissingData(sessionId, request);
        createdBreakpointId = created.breakpointId;
      },
    );

    if (succeeded && (!breakpointDraft?.sourceSessionId || activeSessionIdRef.current === breakpointDraft.sourceSessionId)) {
      setBreakpointDialogOpen(false);
      if (breakpointDraft?.sourceSessionId) {
        setBookmarkSnackMessage("Breakpoint created.");
        setBookmarkSnackOpen(true);
      } else setInspectorTab(1);
      const promoted = !!breakpointDraft?.sourceSessionId;
      setBreakpointDraft(null);
      if (createdBreakpointId) {
        setFocusedBreakpointId(createdBreakpointId);
        if (!promoted) await handleRunToBreakpoint(createdBreakpointId, "forward");
      }
    }
  };

  const handleCreateTimelineBreakpoint = async (
    request: CreateTimelineBreakpointRequest,
  ) => {
    let createdBreakpointId: string | null = null;
    const succeeded = await executeBreakpointMutation(
      async (sessionId) => {
        const created = await breakpointApi.createTimeline(sessionId, request);
        createdBreakpointId = created.breakpointId;
      },
    );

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

  const pendingBookmarks = useMemo<PendingBookmarkChanges>(() => ({
    adds: draftBookmarks,
    edits: bookmarkEdits,
    deletes: deletedBookmarkIds,
  }), [draftBookmarks, bookmarkEdits, deletedBookmarkIds]);

  const pendingBookmarkWork = hasPendingBookmarkChanges(pendingBookmarks);
  const notesDirty = investigationNotes !== savedNotesRef.current;
  const breakpointsDirty = breakpointBaselineRef.current !== null
    && breakpointBaselineRef.current !== snapshotBreakpoints(breakpoints, compositeBreakpoints);

  const captureDraftBookmark = (payload: {
    sampleSequence: number;
    timestampNanoseconds: number | string;
    title?: string | null;
    annotation?: string | null;
    channelId?: string | null;
    evidenceChannelIds?: string[];
  }) => {
    const chart = captureBookmarkChart({
      sampleSequence: Number(payload.sampleSequence),
      sampleCount: session?.sampleCount ?? 0,
      channels,
      // Keep hidden hit channels in the bookmark evidence without changing the live plot.
      selectedChannelIds: [...new Set([
        ...(payload.evidenceChannelIds ?? []).filter(id => !selectedChannelIds.includes(id)),
        ...selectedChannelIds,
        ...(payload.channelId ? [payload.channelId] : []),
      ])],
      axisPins,
      rightAxisChannelIds: effectiveRightAxisIds,
      viewport: readViewport() ?? null,
    });
    const bookmark = createDraftBookmark({
      sampleSequence: payload.sampleSequence, timestampNanoseconds: payload.timestampNanoseconds,
      title: payload.title, annotation: payload.annotation, chart,
    });
    const isDuplicate = (item: { sampleSequence: number; title?: string | null; annotation?: string | null }) =>
      item.sampleSequence === bookmark.sampleSequence &&
      (item.title?.trim() || null) === (bookmark.title?.trim() || null) &&
      (item.annotation?.trim() || null) === (bookmark.annotation?.trim() || null);
    if (chartInvestigationBookmarks.some(isDuplicate)) {
      setBookmarkSnackMessage("This observation is already bookmarked.");
      setBookmarkSnackOpen(true);
      return;
    }
    setDraftBookmarks((current) => current.some(isDuplicate) ? current : [...current, bookmark]);
    if (!context.investigationId && !persistedInvestigationIdRef.current) {
      setDraftMode(true);
    }
    setInvestigationSetupHint(null);
    setBookmarkRevision((value) => value + 1);
    const unnamed = !context.investigationId;
    setBookmarkSnackMessage(
      unnamed
        ? `Bookmarked sample ${bookmark.sampleSequence.toLocaleString()} in draft investigation`
        : `Bookmarked sample ${bookmark.sampleSequence.toLocaleString()}`,
    );
    setBookmarkSnackOpen(true);
  };

  const editDraftOrSavedBookmark = (
    bookmarkId: string,
    title: string | null,
    annotation: string | null,
  ) => {
    const edit = { title: title?.trim() || null, annotation: annotation?.trim() || null };
    if (isDraftBookmarkId(bookmarkId)) {
      setDraftBookmarks((current) => current.map((bookmark) => (
        bookmark.localId === bookmarkId
          ? { ...bookmark, ...edit, modifiedAtUtc: new Date().toISOString() }
          : bookmark
      )));
    } else {
      setBookmarkEdits((current) => ({ ...current, [bookmarkId]: edit }));
    }
    setBookmarkRevision((value) => value + 1);
  };

  const deleteDraftOrSavedBookmark = (bookmarkId: string) => {
    if (isDraftBookmarkId(bookmarkId)) {
      setDraftBookmarks((current) => current.filter((bookmark) => bookmark.localId !== bookmarkId));
    } else {
      setDeletedBookmarkIds((current) => (
        current.includes(bookmarkId) ? current : [...current, bookmarkId]
      ));
      setBookmarkEdits((current) => {
        if (!current[bookmarkId]) return current;
        const next = { ...current };
        delete next[bookmarkId];
        return next;
      });
    }
    setBookmarkRevision((value) => value + 1);
  };

  const handleQuickBookmark = (payload?: {
    sequence?: number;
    timestampNanoseconds?: number | string;
    title?: string;
    annotation?: string;
    evidenceChannelIds?: string[];
  }) => {
    if (!session?.currentSample) {
      setLoadError(domainText("No recording is loaded."));
      return;
    }

    const sequence = payload?.sequence ?? session.currentSample.sequence;
    if (!Number.isSafeInteger(sequence) || sequence < 0 || sequence >= session.sampleCount) {
      setLoadError("No recorded sample is selected to bookmark.");
      return;
    }

    const timestampNanoseconds = payload?.timestampNanoseconds
      ?? (sequence === session.currentSample.sequence ? session.currentSample.timestampNanoseconds : undefined);
    if (timestampNanoseconds == null) {
      void readBookmarkSample(session.sessionId, sequence).then((sample) => {
        if (sample) captureDraftBookmark({ sampleSequence: sequence, timestampNanoseconds: sample.timestampNanoseconds,
          title: payload?.title, annotation: payload?.annotation, evidenceChannelIds: payload?.evidenceChannelIds });
      });
      return;
    }

    captureDraftBookmark({ sampleSequence: sequence, timestampNanoseconds, title: payload?.title, annotation: payload?.annotation, evidenceChannelIds: payload?.evidenceChannelIds });
  };

  const readBookmarkSample = async (sessionId: string, sequence: number) => {
    const request = ++bookmarkRequestRef.current;
    try {
      const result = await recordingApi.getSamples(sessionId, sequence, 1);
      if (activeSessionIdRef.current !== sessionId || request !== bookmarkRequestRef.current) return null;
      const sample = result.samples.find((item) => item.sequence === sequence);
      if (!sample) throw new Error("The recorded sample is unavailable.");
      return sample;
    } catch (error) {
      if (activeSessionIdRef.current === sessionId && request === bookmarkRequestRef.current)
        setLoadError(error instanceof Error ? error.message : "Unable to read the bookmark sample.");
      return null;
    }
  };

  const handleBookmarkHit = async () => {
    if (!session || !breakpointHit) return;
    const sequence = breakpointHit.sequence;
    // Read the exact hit observation (including its timestamp), not the
    // current replay sample. The existing request guard rejects stale sessions.
    const sample = await readBookmarkSample(session.sessionId, sequence);
    if (sample && activeSessionIdRef.current === session.sessionId) {
      captureDraftBookmark({
        sampleSequence: sequence, timestampNanoseconds: sample.timestampNanoseconds,
        evidenceChannelIds: pinnedHitChannelIds,
      });
    }
  };

  const savedInvestigationBookmarks = useActiveInvestigationBookmarks(
    session?.recordingName ?? null,
    context.investigationId,
    savedProjectId,
    bookmarkRevision,
  );

  const chartInvestigationBookmarks = useMemo(
    () => mergeVisibleBookmarks(savedInvestigationBookmarks, pendingBookmarks),
    [savedInvestigationBookmarks, pendingBookmarks],
  );

  const handleCreateCompositeBreakpoint = async (
    request: CreateCompositeBreakpointRequest,
  ) => {
    const succeeded = await executeBreakpointMutation(async (sessionId) => {
      await breakpointApi.createComposite(sessionId, request);
    });

    if (succeeded) {
      setCompositeDialogOpen(false);
    }
  };

  const handleSetBreakpointEnabled = (
    breakpointId: string,
    isEnabled: boolean,
  ) => {
    void executeBreakpointMutation(async (sessionId) => {
      await breakpointApi.setEnabled(
        sessionId,
        breakpointId,
        isEnabled,
      );
    });
  };

  const handleDeleteBreakpoint = (breakpointId: string) => {
    void executeBreakpointMutation(async (sessionId) => {
      await breakpointApi.delete(sessionId, breakpointId);
    });
  };

  // --------------------------------------------------
  // Replay controls
  // --------------------------------------------------

  const replayControls = session ? (
    <ReplayControls
      showDebugControls={!inspectMode}
      currentSequence={session.currentSample?.sequence ?? 0}
      sampleCount={session.sampleCount}
      busy={loading || seeking || breakpointBusy || playbackBusy}
      playbackState={playbackState}
      onPlay={() => void handlePlay()}
      onPause={() => void handlePause()}
      onStop={() => void handleStop()}
      onStepForward={handleStepForward}
      onStepBackward={handleStepBackward}
      onReset={handleReset}
      onContinue={handleContinue}
    />
  ) : null;

  // --------------------------------------------------
  // Toolbar
  // --------------------------------------------------

  const toolbar = (
    <RecordingToolbar
      mode={domain === "frac" ? workspaceMode : undefined}
      onModeChange={(mode) => {
        if (mode === "debug") enterDebug();
        else setWorkspaceMode("inspect");
      }}
      recordingName={session?.recordingName ?? null}
      sampleCount={session?.sampleCount ?? null}
      investigationLabel={session && (context.investigationName || domain === "frac" || draftMode || pendingBookmarkWork || notesDirty)
        ? !context.investigationId
          ? domain === "frac" ? UNSAVED_INVESTIGATION_LABEL : `Investigation: ${DRAFT_INVESTIGATION_LABEL} (unsaved)`
          : `Investigation: ${context.investigationName ?? DRAFT_INVESTIGATION_LABEL}${(pendingBookmarkWork || notesDirty || breakpointsDirty) ? " (unsaved)" : ""}`
        : null}
      investigationSaved={Boolean(context.investigationId)}
      returnToTriage={returnToTriage}
      busy={loading || breakpointBusy || playbackRunningRef.current || playbackBusy}
      saveBusy={saveInvestigationBusy}
      hasChannels={channels.length > 0}
      onOpenInvestigation={() => onSelectSection("investigations")}
      onReturnToTriage={() => onSelectSection("triage")}
      onSaveInvestigation={() => void openSaveInvestigationDialog()}
      onRefresh={handleRefresh}
      onAddBreakpoint={() => {
        setBreakpointDraft(null);
        setBreakpointDialogOpen(true);
        setInspectorTab(1);
      }}
      onImport={() => requestCsvWizardRef.current(null, true)}
    />
  );

  const rememberInvestigationUiBaseline = useCallback(
    (investigationId: string, uiState: InvestigationUiState) => {
      investigationUiBaselineRef.current = {
        investigationId,
        snapshot: snapshotInvestigationUiState(uiState),
      };
      retainViewport(uiState.chartViewport);
    },
    [retainViewport],
  );

  const channelNamesFor = useCallback((ids: string[]) => ids.flatMap((id) => {
    const channel = channels.find((item) => item.channelId === id);
    return channel ? [channel.name] : [];
  }), [channels]);

  const breakpointHitPayload = useCallback((): InvestigationHit | null => {
    if (!breakpointHit) return null;
    return {
      sequenceNumber: breakpointHit.sequence,
      breakpointId: breakpointHit.breakpointId,
      label: breakpointHit.label,
    };
  }, [breakpointHit]);

  const applyInvestigationUiState = useCallback((
    uiState: InvestigationUiState,
    channelList?: ChannelMetadata[],
  ): InvestigationUiState => {
    const source = channelList ?? channels;
    const selected = resolveSavedChannelIds(
      source,
      uiState.selectedChannelNames,
      uiState.selectedChannelIds,
    );
    const nextSelected = selected
      ?? source.slice(0, 3).map((channel) => channel.channelId);
    setSelectedChannelIds(nextSelected);
    const restoredRight = resolveSavedChannelIds(
      source,
      uiState.rightAxisChannelNames,
      uiState.rightAxisChannelIds,
    );
    const right = (restoredRight ?? []).filter((id) => nextSelected.includes(id));
    const currentIds = new Set(source.map((channel) => channel.channelId));
    const savedPins = uiState.axisPins ?? {};
    const pinsStillValid = Object.keys(savedPins).length > 0
      && Object.keys(savedPins).every((id) => currentIds.has(id));
    const pins = pinsStillValid ? savedPins as AxisPins : axisPinsFromSavedLayout(selected, restoredRight);
    setAxisPins(pins);
    const viewport = uiState.chartViewport ?? null;
    if (viewport) {
      restoreViewport(viewport);
    }
    const namesFor = (ids: string[]) => ids.flatMap((id) => {
      const channel = source.find((item) => item.channelId === id);
      return channel ? [channel.name] : [];
    });
    return {
      presentation: uiState.presentation,
      selectedChannelIds: nextSelected,
      rightAxisChannelIds: right,
      selectedChannelNames: namesFor(nextSelected),
      rightAxisChannelNames: namesFor(right),
      axisPins: pins,
      chartViewport: viewport,
    };
  }, [channels, restoreViewport, setAxisPins, setSelectedChannelIds]);

  const resolveExportUiState = useCallback((): InvestigationUiState => ({
    presentation: domain,
    selectedChannelIds,
    rightAxisChannelIds: effectiveRightAxisIds,
    selectedChannelNames: channelNamesFor(selectedChannelIds),
    rightAxisChannelNames: channelNamesFor(effectiveRightAxisIds),
    axisPins,
    chartViewport: readViewport(),
  }), [domain, selectedChannelIds, effectiveRightAxisIds, axisPins, channelNamesFor, readViewport]);

  const persistInvestigation = async (input: {
    name: string;
    description: string | null;
    projectId: string | null;
    investigationId: string | null;
  }) => {
    if (!session) throw new Error(domainText("No recording is loaded."));
    const name = input.name.trim();
    if (!name) throw new Error("Enter an investigation name.");

    const investigationId = input.investigationId
      ?? persistedInvestigationIdRef.current
      ?? crypto.randomUUID();
    persistedInvestigationIdRef.current = investigationId;

    const uiState = resolveExportUiState();
    const bookmarkChanges = buildBookmarkTransaction(
      savedInvestigationBookmarks,
      pendingBookmarks,
    );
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
    setInvestigationNameDraft(null);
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
    await refreshProjectInvestigations();
    return exported;
  };

  const saveRecordingAsProject = async (projectName: string) => {
    if (!session) throw new Error(domainText("No recording is loaded."));

    const project = await projectApi.createProject({ projectName });
    await setActiveProject(project, { keepSession: true });
    await persistInvestigation({
      name: projectName,
      description: investigationNotes.trim() || null,
      projectId: project.projectId,
      investigationId: null,
    });
    setImportSuccess(`${domainText("Saved as project ")}${project.projectName}.`);
  };

  const saveRecordingAsProjectRef = useRef(saveRecordingAsProject);
  saveRecordingAsProjectRef.current = saveRecordingAsProject;
  useEffect(() => {
    registerSaveRecordingAsProject((name) => saveRecordingAsProjectRef.current(name));
    return () => registerSaveRecordingAsProject(null);
  }, [registerSaveRecordingAsProject]);

  const isInvestigationUiDirty = useCallback(() => {
    const investigationId = context.investigationId;
    if (!investigationId || !session) return false;
    const baseline = investigationUiBaselineRef.current;
    if (!baseline || baseline.investigationId !== investigationId) return false;
    return (
      baseline.snapshot !==
      snapshotInvestigationUiState(resolveExportUiState())
    );
  }, [context.investigationId, session, resolveExportUiState]);

  const hasUnsavedInvestigationWork = useCallback(() => {
    return pendingBookmarkWork
      || draftMode
      || (domain === "frac" && !context.investigationId && Boolean(breakpointHit))
      || notesDirty
      || (investigationNameDraft !== null && investigationNameDraft !== context.investigationName)
      || breakpointsDirty
      || isInvestigationUiDirty();
  }, [domain, context.investigationId, breakpointHit, draftMode, pendingBookmarkWork, notesDirty, investigationNameDraft, context.investigationName, breakpointsDirty, isInvestigationUiDirty]);

  useEffect(() => {
    registerProjectChangeGuard(async () => {
      if (pendingProjectChangeRef.current || loading || wizardOpen || saveInvestigationBusy || sampleRecordingBusy || breakpointBusy || seeking || playbackBusy) {
        setLoadError("Finish the current operation before switching wells.");
        return false;
      }
      if (!session || !hasUnsavedInvestigationWork()) return true;
      if (playbackRunningRef.current) await handlePause();
      return new Promise<boolean>((resolve) => {
        pendingProjectChangeRef.current = resolve;
        setSessionNavDiscardOpen(true);
      });
    });
    return () => registerProjectChangeGuard(null);
  });

  const openSaveInvestigationDialog = useCallback(async () => {
    if (!session) return;
    const updating = Boolean(persistedInvestigationIdRef.current || context.investigationId);
    setSaveInvestigationError(null);
    setSaveInvestigationDescription(investigationNotes);
    setSaveNewProjectName("");
    setSaveInvestigationProjectId(domain === "frac" && activeProject ? activeProject.projectId : updating ? (savedProjectId ?? "") : (activeProject?.projectId ?? ""));
    setSaveInvestigationName(investigationName);

    try {
      const projects = await projectApi.getOpenProjects();
      setSaveInvestigationProjects(domain === "frac" && activeProject ? projects.filter(project => project.projectId === activeProject.projectId) : projects);
    } catch {
      setSaveInvestigationProjects([]);
    }

    setSaveInvestigationOpen(true);
  }, [activeProject, context.investigationId, investigationName, investigationNotes, savedProjectId, session, domain]);

  const handleSaveInvestigation = async () => {
    if (!session) return;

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
        if (!projectName) {
          setSaveInvestigationError(domainText("Enter a project name."));
          return;
        }
        const project = await projectApi.createProject({ projectName });
        await setActiveProject(project, { keepSession: true });
        projectId = project.projectId;
      } else if (projectId) {
        const selected = saveInvestigationProjects.find((project) => project.projectId === projectId);
        if (selected) await setActiveProject(selected, { keepSession: true });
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
        finishProjectChange(true);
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
        if (pendingSampleRef.current) {
          pendingSampleRef.current = false;
          void launchSampleRef.current();
        }
      }
    } catch (error) {
      setSaveInvestigationError(
        errorMessage(error, "Unable to save this investigation."),
      );
    } finally {
      setSaveInvestigationBusy(false);
    }
  };

  const openCsvWizard = useCallback((file: File | null, confirmTimestamp: boolean) => {
    const start = () => {
      setLoadError(null);
      setWizardSessionId(null);
      setWizardFile(file);
      setWizardConfirmTimestamp(confirmTimestamp);
      setWizardOpen(true);
      if (file?.name !== FIRST_INVESTIGATION_FILE) setFirstInvestigationGuide(false);
    };
    start();
  }, []);

  const requestCsvWizard = useCallback((file: File | null, confirmTimestamp: boolean) => {
    if (file && !isCsvFile(file)) {
      setLoadError(domainText("Drop a .csv file to open a recording."));
      return;
    }
    if (wizardOpen || loading) return;

    if (hasUnsavedInvestigationWork()) {
      pendingWizardRef.current = { file, confirmTimestamp };
      setSessionNavDiscardOpen(true);
      return;
    }

    openCsvWizard(file, confirmTimestamp);
  }, [wizardOpen, loading, hasUnsavedInvestigationWork, openCsvWizard, domainText]);

  useEffect(() => {
    requestCsvWizardRef.current = requestCsvWizard;
  }, [requestCsvWizard]);

  const installSampleBreakpoint = async (
    sessionId: string,
    loadedChannels: ChannelMetadata[],
  ) => {
    const request = firstInvestigationBreakpointRequest(loadedChannels);
    if (!request) return;

    const created = await breakpointApi.create(sessionId, request);
    if (activeSessionIdRef.current !== sessionId) return;

    const listed = await breakpointApi.list(sessionId);
    if (activeSessionIdRef.current !== sessionId) return;

    const composites = listed.compositeBreakpoints ?? [];
    setBreakpoints(listed.breakpoints);
    setCompositeBreakpoints(composites);
    breakpointBaselineRef.current = snapshotBreakpoints(listed.breakpoints, composites);
    setFocusedBreakpointId(created.breakpointId);
    setInspectorTab(1);
    setBreakpointHitsRefreshKey((value) => value + 1);
  };

  const handleWizardImported = async (result: CreateSessionResponse, keepUnassigned = false) => {
    const sourceProjectId = currentProjectIdRef.current;
    const quick = domain === "frac" && !wizardConfirmTimestamp;
    const loaded = await loadRecording(result.sessionId, {
      selectChannels: quick ? "default" : "none", numericDefaults: quick, sourceProjectId,
      ...(keepUnassigned ? { destinationProjectId: null, leaveWell: domain === "frac" } : {}),
    });
    if (!loaded || activeSessionIdRef.current !== result.sessionId) return false;
    setWizardSessionId(result.sessionId);
    if (wizardFile?.name === FIRST_INVESTIGATION_FILE) {
      try {
        await installSampleBreakpoint(result.sessionId, loaded);
      } catch {
        // The guide asks for the breakpoint when it could not be added.
      }
      setFirstInvestigationGuide(true);
    }
    return activeSessionIdRef.current === result.sessionId;
  };

  const finishQuickOpen = (result: CreateSessionResponse, warnings: string[], match: WellMatchResult | null, hasPreset: boolean) => {
    if (activeSessionIdRef.current !== result.sessionId) return;
    setWizardOpen(false);
    setWizardFile(null);
    setWizardSessionId(null);
    setShowWellCatalog(false);
    setReturnToTriage(false);
    setReplayCursorVisible(true);
    setDraftMode(hasPreset);
    setImportSuccess(null);
    setQuickOpenNotice({ sessionId: result.sessionId, warnings, match });
    onSelectSection("recordings");
  };

  const launchSampleRecording = async () => {
    if (sampleRecordingBusy) return;
    setSampleRecordingBusy(true);
    const version = ++loadVersionRef.current;
    let sampleProjectId = activeProjectId;
    setLoadError(null);
    setFirstInvestigationGuide(false);
    try {
      if (!activeProject && domain !== "frac") {
        const projects = await projectApi.getAvailableProjects();
        const names = new Set(projects.map((project) => project.projectName.toLowerCase()));
        let projectName = "Sample project";
        for (let suffix = 2; names.has(projectName.toLowerCase()); suffix++) {
          projectName = `Sample project ${suffix}`;
        }
        const project = await projectApi.createProject({ projectName });
        await setActiveProject(project, { keepSession: true });
        sampleProjectId = project.projectId;
      }
      const response = await fetch(FIRST_INVESTIGATION_URL);
      if (!response.ok) {
        throw new Error(domainText("The sample recording could not be loaded."));
      }
      const blob = await response.blob();
      const file = new File([blob], FIRST_INVESTIGATION_FILE, { type: "text/csv" });
      const created = await recordingApi.importCsv(file);
      const loaded = await loadRecording(created.sessionId, {
        selectChannels: "default", version,
        destinationProjectId: domain === "frac" ? null : sampleProjectId,
        leaveWell: domain === "frac", numericDefaults: domain === "frac",
      });
      if (version !== loadVersionRef.current) return;
      if (!loaded) {
        throw new Error(domainText("The sample recording could not be opened."));
      }
      try {
        await installSampleBreakpoint(created.sessionId, loaded);
      } catch {
        // The guide asks for the breakpoint when it could not be added.
      }
      if (version !== loadVersionRef.current || activeSessionIdRef.current !== created.sessionId) return;
      if (domain !== "frac") setAutoSaveProjectImport(created.sessionId);
      setShowWellCatalog(false);
      setReturnToTriage(false);
      setFirstInvestigationGuide(true);
      onSelectSection("recordings");
    } catch (error) {
      setLoadError(errorMessage(error, domainText("The sample recording could not be loaded.")));
    } finally {
      setSampleRecordingBusy(false);
    }
  };
  launchSampleRef.current = launchSampleRecording;

  const openSampleRecording = () => {
    if (sampleRecordingBusy || wizardOpen || loading) return;
    if (hasUnsavedInvestigationWork()) {
      pendingSampleRef.current = true;
      setSessionNavDiscardOpen(true);
      return;
    }
    void launchSampleRecording();
  };

  const registerSessionInActiveProject = async () => {
    if (!activeProject || !session) return;
    if (domain === "frac") {
      await recordingCatalogApi.attach(activeProject.projectId, session.recordingId);
      if (activeProject.projectId !== currentProjectIdRef.current || session.sessionId !== activeSessionIdRef.current) return;
      if (breakpoints.length || compositeBreakpoints.length) setDraftMode(true);
      notifyProjectsChanged();
      return;
    }
    await persistInvestigation({
      name: context.investigationName?.trim() || session.recordingName,
      description: investigationNotes.trim() || null,
      projectId: activeProject.projectId,
      investigationId: persistedInvestigationIdRef.current || context.investigationId || null,
    });
  };

  const registerSessionRef = useRef(registerSessionInActiveProject);
  registerSessionRef.current = registerSessionInActiveProject;
  useEffect(() => {
    if (!autoSaveProjectImport || !activeProject || !session || session.sessionId !== autoSaveProjectImport) return;
    setAutoSaveProjectImport(null);
    void registerSessionRef.current().catch((error: unknown) => {
      setLoadError(errorMessage(error, domainText("Unable to save this recording in the active project.")));
    });
  }, [activeProject, session, autoSaveProjectImport, domainText]);

  const closeCsvWizard = (imported: boolean) => {
    setWizardOpen(false);
    setWizardFile(null);
    setBreakpointDialogOpen(false);
    setBreakpointDraft(null);
    setCompositeDialogOpen(false);
    if (imported) {
      if (session && !firstInvestigationGuide) setImportGuideSessionId(session.sessionId);
      if (activeProject) {
        void registerSessionInActiveProject().catch((error) => {
          setLoadError(error instanceof Error ? error.message : domainText("Unable to save this recording in the active project."));
        });
      } else if (domain !== "frac" || breakpoints.length || compositeBreakpoints.length) {
        setDraftMode(true);
      }
      onSelectSection("recordings");
    }
  };

  const completeCsvWizard = async (mode: CsvWizardFinish) => {
    if (!session) throw new Error(domainText("A recording is required."));
    if (activeProject) {
      await registerSessionInActiveProject();
    } else if (domain !== "frac" || breakpoints.length || compositeBreakpoints.length) {
      setDraftMode(true);
    }
    const breakpointCount = breakpoints.length + compositeBreakpoints.length;
    setWizardOpen(false);
    setWizardFile(null);
    setBreakpointDialogOpen(false);
    setBreakpointDraft(null);
    setCompositeDialogOpen(false);
    if (!firstInvestigationGuide) setImportGuideSessionId(session.sessionId);
    onSelectSection(mode === "investigate" ? "investigations" : "recordings");
    setReplayCursorVisible(true);
    setWorkspaceMode(mode === "investigate" ? "inspect" : "debug");
    setInspectorTab(breakpointCount > 0 ? 1 : 0);
    if (mode !== "run") return;

    const reset = await handleReset();
    if (!reset) return;
    if (breakpointCount > 0) {
      await handleContinue();
      return;
    }
    await handlePlay(reset);
  };

  // --------------------------------------------------
  // Chart
  // --------------------------------------------------

  const chart = (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        minWidth: 0,
        minHeight: 0,
        position: "relative",
      }}
    >
      {loading && (
        <Box
          sx={{
            position: "absolute",
            inset: 0,
            zIndex: 2,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            bgcolor: "background.paper",
            opacity: 0.85,
          }}
        >
          <CircularProgress size={30} />
        </Box>
      )}

      {session ? (
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            overflow: "hidden",
          }}
        >
          <RecordingChart
            key={chartNavigationEpoch}
            defaultStackedByUnit={inspectMode}
            showBreakpointTimeline={!inspectMode}
            sessionId={session.sessionId}
            sampleCount={session.sampleCount}
            channels={channels}
            selectedChannelIds={selectedChannelIds}
            axisPins={axisPins}
            onAxisPinChange={handleAxisPinChange}
            onClearAxisPins={clearAllAxisPins}
            onEffectiveRightAxisChange={setEffectiveRightAxisIds}
            onSeriesColorsChange={setSeriesColors}
            currentSequence={
              session.currentSample?.sequence ?? null
            }
            showCursor={replayCursorVisible}
            playbackState={playbackState}
            slidingWindow={slidingWindow}
            currentTimestampNanoseconds={session.currentSample?.timestampNanoseconds ?? null}
            timestampOrigin={session.timestampOrigin ?? "Unix"}
            onSeek={handleSeek}
            onScrubStart={handleScrubStart}
            onScrubEnd={(sequence) => void handleScrubEnd(sequence)}
            onOpenBreakpointDialog={inspectMode ? undefined : handleOpenBreakpointDialog}
            onQuickBookmarkSample={(payload) => void handleQuickBookmark(payload)}
            investigationBookmarks={chartInvestigationBookmarks}
            timelineEvents={recordingTimeline?.events ?? []}
            timelineStages={recordingTimeline?.stages ?? []}
            viewportFocusRequestId={viewportFocusRequestId}
            viewportFocusSequence={viewportFocusSequence}
            viewportFocusRange={viewportFocusRange}
            restoreChartViewport={restoreChartViewport}
            restoreChartViewportRequestId={restoreChartViewportRequestId}
            registerChartViewportReader={registerChartViewportReader}
            breakpoints={breakpoints}
            compositeBreakpoints={compositeBreakpoints}
            breakpointHitsRefreshKey={breakpointHitsRefreshKey}
            onBreakpointTimelineHit={(sequence, breakpointId) => {
              setFocusedBreakpointId(breakpointId);
              setInspectorTab(1);
              focusViewport(sequence);
            }}
          />
        </Box>
      ) : (
        <Box
          sx={{
            display: "flex",
            flex: 1,
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 1.5,
            textAlign: "center",
            px: 2,
          }}
        >
          <ShowChartIcon
            sx={{
              fontSize: 56,
              color: "text.disabled",
            }}
          />

          <Typography variant="h6" sx={{ fontWeight: 600 }}>{domainText("No recording loaded")}</Typography>

          <Typography variant="body2" color="text.secondary">{domainText("Import a CSV recording to begin exploring and debugging time-series data.")}</Typography>

          <Button
            variant="outlined"
            startIcon={<UploadFileIcon />}
            onClick={() => requestCsvWizardRef.current(null, true)}
            sx={{ mt: 1 }}
          >
            Import CSV
          </Button>
        </Box>
      )}
    </Box>
  );

  // --------------------------------------------------
  // Inspector: Channels | Breakpoints | Values
  // --------------------------------------------------

  const breakpointPanel = session && (
    <BreakpointPanel
      breakpoints={breakpoints}
      compositeBreakpoints={compositeBreakpoints}
      channels={channels}
      loading={loading}
      busy={breakpointBusy || seeking || playbackRunningRef.current || playbackBusy}
      error={breakpointError}
      onAdd={() => {
        setBreakpointDraft(null);
        setBreakpointDialogOpen(true);
      }}
      onEdit={(breakpoint) => {
        if (breakpoint.operator === "FrozenRow" || breakpoint.operator === "MissingLongerThan" || breakpoint.operator === "TimelineEvent" ||
          breakpoint.operator === "TimelineStage") return;
        setBreakpointDraft({
          breakpointId: breakpoint.breakpointId,
          channelId: breakpoint.channelId,
          operator: breakpoint.operator,
          threshold: breakpoint.threshold,
          value: breakpoint.value,
          stateful: breakpoint.stateful,
        });
        setBreakpointDialogOpen(true);
      }}
      onRunTo={(breakpointId, direction) => {
        void handleRunToBreakpoint(breakpointId, direction);
      }}
      focusedBreakpointId={focusedBreakpointId}
      coverage={breakpointCoverage}
      onAddComposite={() => setCompositeDialogOpen(true)}
      onSetEnabled={handleSetBreakpointEnabled}
      onDelete={handleDeleteBreakpoint}
    />
  );

  const channelPanel = (
    <RecordingInspector
      showBreakpoints={!inspectMode}
      activeTab={inspectorTab}
      onTabChange={setInspectorTab}
      channels={
        <ChannelSelectionPanel
          channels={channels}
          selectedChannelIds={selectedChannelIds}
          axisPins={axisPins}
          effectiveRightAxisChannelIds={effectiveRightAxisIds}
          onSelectionChange={handleChannelSelectionChange}
          onAxisPinChange={handleAxisPinChange}
          onClearAllAxisPins={clearAllAxisPins}
        />
      }
      breakpoints={breakpointPanel}
      values={session?.currentSample ? (
          <ChannelList
            sample={session.currentSample}
            previousSample={previousWatchSample}
            channels={channels}
            selectedChannelIds={selectedChannelIds}
            seriesColors={valueSeriesColors}
            showChangeNavigation={!inspectMode}
            navigationBusy={loading || breakpointBusy || playbackRunningRef.current || playbackBusy}
            onNextChange={(channelId) => void handleChangeNavigation(channelId, "next")}
            onPreviousChange={(channelId) => void handleChangeNavigation(channelId, "previous")}
          />
        ) : (
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ p: 2 }}
          >
            No current sample available.
          </Typography>
      )}
      timeline={
        <RecordingTimelinePanel
          preferredTab={timelineTab}
          onTabChange={setTimelineTab}
          timeline={recordingTimeline}
          loading={timelineLoading}
          currentSequence={session?.currentSample?.sequence ?? null}
          onSeek={(sequence) => void handleNavigateToSample(sequence)}
        />
      }
      anomalies={session ? (
        <AnomalyScanPanel
          key={session.sessionId}
          sessionId={session.sessionId}
          channels={channels}
          timestampOrigin={session.timestampOrigin}
          onInitialScan={initialScanSessionId === session.sessionId ||
            (inspectMode && backgroundScanSessionId === session.sessionId) ? clearInitialScan : undefined}
          deferInitialScan={initialScanSessionId !== session.sessionId && backgroundScanSessionId === session.sessionId}
          onScanStateChange={setTimelineScan}
          onJumpToSample={(sequence, channelId, range) => { void handleSeek(sequence, channelId, false, range); }}
          onBookmark={(suggestion) => {
            const sessionId = session.sessionId;
            const sequence = suggestion.triggerSequence;
            void readBookmarkSample(sessionId, sequence).then((sample) => {
              if (sample) setAnomalyBookmark({ sessionId, sequence, timestamp: sample.timestampNanoseconds, title: suggestion.summary, channelId: suggestion.channelId });
            });
          }}
          onCreateBreakpoint={(draft) => {
            enterDebug();
            setBreakpointError(null);
            setBreakpointDraft(draft);
            setBreakpointDialogOpen(true);
          }}
        />
      ) : null}
    />
  );

  // --------------------------------------------------
  // Status bar
  // --------------------------------------------------

  const details = (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 2,
        minHeight: 22,
        px: 0.25,
      }}
    >
      <Typography
        variant="caption"
        color="text.secondary"
        noWrap
        sx={{ fontSize: "0.7rem" }}
      >
        {session
          ? `Session: ${session.sessionId}`
          : "Ready"}
      </Typography>

      <Typography
        variant="caption"
        color="text.secondary"
      >
        {channels.length} channels
      </Typography>
    </Box>
  );

  const navigationBusy =
    loading || seeking || breakpointBusy ||
    playbackRunningRef.current || playbackBusy;

  const executeOpenInvestigation = async (
    investigationId: string,
    projectId: string,
    destination: "recordings" | "investigations" = "recordings",
  ) => {
    const version = ++loadVersionRef.current;
    let candidateId: string | null = null;
    const sourceProjectId = currentProjectIdRef.current;
    const isCurrentRequest = () => mountedRef.current && version === loadVersionRef.current &&
      (sourceProjectId === currentProjectIdRef.current || (projectId || null) === currentProjectIdRef.current);
    cancelLocalPlayback();
    setLoadError(null);
    setLoading(true);

    try {
      const project = projectId
        ? (await projectApi.getOpenProjects()).find((item) => item.projectId === projectId)
        : undefined;
      if (!isCurrentRequest()) return;
      if (projectId && !project) throw new Error(domainText("Open the investigation's project before opening the investigation."));
      const opened = await investigationApi.openInvestigation(investigationId, {
        projectId: projectId || null,
      });
      candidateId = opened.sessionId;
      if (!isCurrentRequest()) return;

      const document = await investigationApi.getInvestigation(
        investigationId,
        projectId || null,
      );

      const loadedChannels = await loadRecording(opened.sessionId, {
        selectChannels: document.uiState ? "none" : "default",
        resumeCursor: false,
        version,
        sourceProjectId,
        destinationProjectId: projectId || null,
      });
      if (!loadedChannels || !isCurrentRequest() || activeSessionIdRef.current !== opened.sessionId) return;

      setWorkspaceMode("debug");
      const savedHit = document.session.breakpointHit;
      setBreakpointHitDismissed(false);
      setBreakpointHit(savedHit
        ? {
            sequence: savedHit.sequenceNumber,
            breakpointId: savedHit.breakpointId ?? null,
            channelId: null,
            label: savedHit.label ?? null,
          }
        : null);

      if (document.uiState) {
        const uiState: InvestigationUiState = {
          presentation: domain,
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

      const name =
        document.metadata?.name?.trim() ||
        opened.investigationName ||
        opened.recordingName;
      const description = document.metadata?.description?.trim() ?? "";
      savedNotesRef.current = description;
      setInvestigationNotes(description);
      setInvestigationNameDraft(null);
      setSavedProjectId(projectId || null);
      persistedInvestigationIdRef.current = investigationId;
      setDraftMode(false);
      if (project) await setActiveProject(project, { keepSession: true });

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
      deepLinkStartedRef.current = `${investigationId}:${projectId}`;
      onInvestigationOpened?.(investigationId, projectId);
      setShowWellCatalog(false);
      onSelectSection(destination);
    } catch (error) {
      if (!isCurrentRequest()) return;
      if (
        error instanceof ApiError
        && error.status === 404
        && loadLastInvestigation()?.investigationId === investigationId
      ) {
        clearLastInvestigation();
      }
      const message = formatOpenInvestigationError(error);
      setLoadError(message);
      if (
        message.includes("local catalog")
        || message.includes("Import the CSV")
      ) {
        onSelectSection("recordings");
      }
    } finally {
      if (candidateId) void releaseUnadoptedSession(candidateId, activeSessionIdRef.current);
      if (version === loadVersionRef.current) setLoading(false);
    }
  };

  const openInvestigationRef = useRef(executeOpenInvestigation);
  useEffect(() => {
    openInvestigationRef.current = executeOpenInvestigation;
  });

  useEffect(() => {
    if (!investigationRequest) return;
    if (investigationRequest.nonce === seenInvestigationRequestRef.current) return;
    seenInvestigationRequestRef.current = investigationRequest.nonce;
    void openInvestigationRef.current(
      investigationRequest.investigationId,
      investigationRequest.projectId,
    );
  }, [investigationRequest]);

  const openTreatment = async (recordingId: string, view: "channels" | "events" | "stages" = "channels") => {
    if (!activeProjectId || navigationBusy) return;
    if (session?.recordingId !== recordingId) {
      if (!await confirmProjectChange()) return;
      const sourceProject = activeProjectId;
      if (sourceProject !== currentProjectIdRef.current) return;
      try {
        const candidate = await recordingCatalogApi.open(recordingId, sourceProject);
        if (sourceProject !== currentProjectIdRef.current) { void releaseUnadoptedSession(candidate.sessionId, activeSessionIdRef.current); return; }
        const loaded = await loadRecording(candidate.sessionId, { sourceProjectId: sourceProject });
        if (!loaded) return;
      } catch (error) { setLoadError(errorMessage(error, domainText("Unable to open recording."))); return; }
    }
    setInspectorTab(view === "channels" ? 0 : 3);
    if (view !== "channels") setTimelineTab(view);
    setShowWellCatalog(false);
    onSelectSection("recordings");
  };

  const openImportedWell = async (well: WellAssignmentDestination): Promise<boolean> => {
    if (well.projectId !== currentProjectIdRef.current) {
      const sourceProjectId = currentProjectIdRef.current;
      if (!await confirmProjectChange() || sourceProjectId !== currentProjectIdRef.current) return false;
      const project = await projectApi.openProject({ rootPath: well.rootPath });
      if (project.projectId !== well.projectId) throw new Error("The destination well has changed. Open the correct well from Wells.");
      // The user requested its treatment list, not an old investigation.
      await setActiveProject(project, { restoreInvestigation: false });
    }
    setShowWellCatalog(true);
    setReturnToTriage(false);
    onSelectSection("recordings");
    return true;
  };

  const viewBulkImportDestination = async () => {
    if (!bulkImportNotice || bulkDestinationBusy) return;
    if (bulkImportNotice.wells.length > 1) {
      onSelectSection("projects");
      return;
    }
    const destination = bulkImportNotice.wells[0]?.well;
    if (!destination) return;
    setBulkDestinationBusy(true);
    setLoadError(null);
    try {
      await openImportedWell(destination);
    } catch (error) {
      setLoadError(`Treatments remain imported, but the well could not be opened. ${errorMessage(error, "Open the well from Wells and try again.")}`);
    } finally {
      setBulkDestinationBusy(false);
    }
  };

  const handleOpenInvestigation = async (
    investigationId: string,
    projectId: string,
  ) => {
    requestSessionNavigation({
      kind: "open",
      investigationId,
      projectId,
    });
  };

  const handleOpenInvestigationRef = useRef(handleOpenInvestigation);
  handleOpenInvestigationRef.current = handleOpenInvestigation;
  const deepLinkStartedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!deepLinkInvestigation) return;

    const { investigationId, projectId } = deepLinkInvestigation;
    const key = `${investigationId}:${projectId}`;
    if (deepLinkStartedRef.current === key) return;

    deepLinkStartedRef.current = key;
    onDeepLinkHandled?.();
    void handleOpenInvestigationRef.current(investigationId, projectId);
  }, [deepLinkInvestigation, onDeepLinkHandled]);

  const showBulkNotice = domain === "frac" && !bulkImportOpen && bulkImportNotice &&
    (section === "recordings" || section === "triage" || section === "projects");
  const canViewBulkDestination = bulkImportNotice && (bulkImportNotice.wells.length > 1
    ? section !== "projects"
    : bulkImportNotice.wells.length === 1 &&
      (activeProjectId !== bulkImportNotice.wells[0].well.projectId || section !== "recordings" || (session && !showWellCatalog)));

  const projectsView = (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
      }}
    >
      <ProjectDashboard
        onOpenInvestigation={handleOpenInvestigation}
        openInvestigationBusy={navigationBusy}
      />
    </Box>
  );

  const settingsView = (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
        overflow: "hidden",
      }}
    >
      <AppSettingsPanel
        themeMode={themeMode}
        onToggleTheme={onToggleTheme ?? (() => undefined)}
        tooltipsEnabled={tooltipsEnabled}
        onToggleTooltips={onToggleTooltips ?? (() => undefined)}
        slidingWindow={slidingWindow}
        onSlidingWindowChange={updateSlidingWindow}
      />
    </Box>
  );

  const investigationsView = (
    <InvestigationExplorer
      hasSession={Boolean(session)}
      activeInvestigationId={context.investigationId ?? null}
      activeProjectId={savedProjectId ?? activeProject?.projectId ?? null}
      busy={navigationBusy}
      revision={bookmarkRevision}
      projectListRevision={projectListRevision}
      key={domain === "frac" ? activeProjectId ?? "no-well" : "general"}
      onProjectOpened={(project) => setActiveProject(project, domain === "general" ? { keepSession: true } : undefined)}
      beforeProjectChange={confirmProjectChange}
      onOpenTreatment={openTreatment}
      activeInvestigationName={investigationName || DRAFT_INVESTIGATION_LABEL}
      unsavedChanges={hasUnsavedInvestigationWork()}
      saveBusy={saveInvestigationBusy}
      onSave={() => void openSaveInvestigationDialog()}
      sessionId={session?.sessionId}
      selectedChannelIds={selectedChannelIds}
      breakpointPanel={breakpointPanel}
      onOpenBreakpoints={(investigationId, projectId) => requestSessionNavigation({
        kind: "open", investigationId, projectId, destination: "investigations",
      })}
      onOpenBookmarks={(investigationId, projectId) => requestSessionNavigation({
        kind: "open", investigationId, projectId, destination: "investigations",
      })}
      onOpen={async (investigationId, projectId) => requestSessionNavigation({
        kind: "open", investigationId, projectId, destination: "investigations",
      })}
      onListChanged={() => setBookmarkRevision((value) => value + 1)}
    >
      {(view) => <InvestigationPanel
        savedRevision={bookmarkRevision}
        view={view}
        sessionId={session?.sessionId ?? null}
        recordingName={session?.recordingName ?? null}
        currentSequence={session?.currentSample?.sequence ?? null}
        currentTimestampNanoseconds={
          session?.currentSample?.timestampNanoseconds ?? null
        }
        timestampOrigin={session?.timestampOrigin ?? "Unix"}
        navigationBusy={navigationBusy}
        setupHint={investigationSetupHint}
        selectedChannelIds={selectedChannelIds}
        onSeek={(sequence) => void handleNavigateToSample(sequence)}
        onBookmarksChanged={() => {
          setBookmarkRevision((value) => value + 1);
        }}
        onRestoreUiState={applyInvestigationUiState}
        resolveExportUiState={resolveExportUiState}
        isUiStateDirty={isInvestigationUiDirty}
        isInvestigationDirty={hasUnsavedInvestigationWork}
        onUiStateBaselineSaved={rememberInvestigationUiBaseline}
        onOpenInvestigation={handleOpenInvestigation}
        breakpointHit={breakpointHitPayload()}
        pendingBookmarks={pendingBookmarks}
        isolateDraft={(draftMode || (domain === "frac" && Boolean(session))) && !context.investigationId}
        linkedProjectId={domain === "frac" ? activeProjectId : savedProjectId}
        name={investigationName}
        onNameChange={setInvestigationNameDraft}
        notes={investigationNotes}
        onNotesChange={setInvestigationNotes}
        onNotesBaseline={(value) => {
          savedNotesRef.current = value;
          setInvestigationNotes(value);
        }}
        onCaptureBookmark={captureDraftBookmark}
        onEditBookmark={editDraftOrSavedBookmark}
        onDeleteBookmark={deleteDraftOrSavedBookmark}
        onDiscardUnsaved={() => {
          setDraftBookmarks([]);
          setBookmarkEdits({});
          setDeletedBookmarkIds([]);
          setInvestigationNotes(savedNotesRef.current);
          setInvestigationNameDraft(null);
          if (!context.investigationId) {
            setDraftMode(false);
            persistedInvestigationIdRef.current = null;
          }
        }}
        onPersistInvestigation={async (input) => {
          const exported = await persistInvestigation({
            ...input,
            projectId: domain === "frac" && activeProjectId ? activeProjectId : input.projectId,
            investigationId: input.investigationId
              || persistedInvestigationIdRef.current
              || context.investigationId
              || null,
          });
          return exported.investigationId;
        }}
      />}
    </InvestigationExplorer>
  );

  const dashboardView = (
    <RecordingDebuggerDashboard
      session={session}
      channelCount={channels.length}
      breakpoints={breakpoints}
      compositeBreakpoints={compositeBreakpoints}
      onImport={() => requestCsvWizardRef.current(null, true)}
      onOpenTriage={() => onSelectSection("triage")}
      onQuickOpenFile={(file) => requestCsvWizardRef.current(file, false)}
      quickOpenBusy={wizardOpen || sampleRecordingBusy}
      onLoadMustangDemo={() => setMustangDemoOpen(true)}
      onTrySample={() => void openSampleRecording()}
      projectId={domain === "frac" ? activeProjectId : null}
      onOpenRecording={(result) => void handleImportSuccess(result)}
      onResumeDebugging={() => onSelectSection("recordings")}
      onManageBreakpoints={() => {
        enterDebug();
        onSelectSection("recordings");
        setInspectorTab(1);
      }}
      onOpenInvestigations={() => onSelectSection("investigations")}
      onGoToSample={(sequence) => {
        void handleNavigateToSample(sequence).then(() => onSelectSection("recordings"));
      }}
      bookmarkRefreshKey={bookmarkRevision}
      onOpenInvestigation={handleOpenInvestigation}
      openInvestigationBusy={loading || navigationBusy}
      liveBookmarks={chartInvestigationBookmarks}
      investigationLabel={
        context.investigationName
        ?? ((domain === "frac" && session) ? UNSAVED_INVESTIGATION_LABEL : (draftMode || pendingBookmarkWork) ? DRAFT_INVESTIGATION_LABEL : null)
      }
      bookmarksAreDraft={!context.investigationId && (draftMode || pendingBookmarkWork)}
    />
  );

  const sectionPlaceholder = (
    <Box
      sx={{
        display: "flex",
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        px: 2,
      }}
    >
      <Typography variant="body2" color="text.secondary" sx={{ textAlign: "center" }}>{domainText("This section is not available yet. Open the Dashboard or Recordings view.")}</Typography>
    </Box>
  );

  // --------------------------------------------------
  // Render
  // --------------------------------------------------

  return (
    <>
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          width: "100%",
          height: "100%",
          minWidth: 0,
          minHeight: 0,
          overflow: "hidden",
        }}
      >
        {session && importGuideSessionId === session.sessionId && !wizardOpen &&
          (section === "dashboard" || section === "recordings" || section === "investigations") && (
          <Alert severity="info" sx={{ flexShrink: 0, mb: 0.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>What would you like to look for?</Typography>
            <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap" }} spacing={1}>
              <Button size="small" onClick={() => {
                setImportGuideSessionId(null);
                setInitialScanSessionId(session.sessionId);
                revealInspector();
                setInspectorTab(4);
                onSelectSection("recordings");
              }}>Scan for anomalies</Button>
              <Button size="small" onClick={() => {
                setImportGuideSessionId(null);
                enterDebug();
                setBreakpointError(null);
                setBreakpointDraft(selectedChannelIds.length === 1 ? { channelId: selectedChannelIds[0] } : null);
                setInspectorTab(1);
                onSelectSection("recordings");
                setBreakpointDialogOpen(true);
              }}>Add a breakpoint</Button>
              <Button size="small" color="inherit" onClick={() => setImportGuideSessionId(null)}>Dismiss</Button>
            </Stack>
          </Alert>
        )}

        {firstInvestigationGuide && session && section === "recordings" && (
          <FirstInvestigationGuide
            standalone={domain === "frac" && !activeProjectId}
            onStepThrough={inspectMode ? () => { enterDebug(); setInspectorTab(1); } : undefined}
            step={firstInvestigationStep({
              breakpointCount: breakpoints.length + compositeBreakpoints.length,
              hasHit: breakpointHit !== null,
              bookmarkCount: chartInvestigationBookmarks.length,
              saved: Boolean(context.investigationId),
              unsavedEvidence: pendingBookmarkWork,
            })}
            onDismiss={() => setFirstInvestigationGuide(false)}
            onSave={() => {
              void openSaveInvestigationDialog();
            }}
          />
        )}

        {breakpointHit && !breakpointHitDismissed && section === "recordings" && session && (
          <BreakpointHitPanel
            sequence={breakpointHit.sequence}
            label={breakpointHit.label}
            currentSequence={session.currentSample?.sequence ?? -1}
            playing={playbackState === "playing"}
            busy={loading || seeking || breakpointBusy || playbackBusy}
            onGoToHit={() => void handleNavigateToSample(breakpointHit.sequence)}
            onBookmarkHit={() => void handleBookmarkHit()}
            hiddenChannelNames={hiddenHitChannels.map(channel => channel.name)}
            onShowChannels={() => handleChannelSelectionChange([
              ...selectedChannelIds, ...hiddenHitChannels.map(channel => channel.channelId),
            ])}
            onDismiss={() => setBreakpointHitDismissed(true)}
            onStepThrough={inspectMode ? enterDebug : undefined}
          >
            {!inspectMode && <HitChangePanel
              key={`${session.sessionId}:${breakpointHit.breakpointId ?? "hit"}:${breakpointHit.sequence}`}
              sessionId={session.sessionId}
              hitSequence={breakpointHit.sequence}
              breakpointChannelIds={pinnedHitChannelIds}
              watchedChannelIds={selectedChannelIds}
              onJumpToSample={(sequence) => void handleNavigateToSample(sequence)}
              onBookmark={(payload) => {
                if (activeSessionIdRef.current !== session.sessionId) return;
                handleQuickBookmark({
                  sequence: payload.sequence,
                  timestampNanoseconds: payload.timestampNanoseconds,
                  title: payload.title,
                  annotation: payload.annotation,
                  evidenceChannelIds: pinnedHitChannelIds,
                });
              }}
            />}
          </BreakpointHitPanel>
        )}

        <Snackbar
          open={section === "recordings" && replaySearchNotice !== null && replaySearchNotice.sessionId === session?.sessionId}
          anchorOrigin={{ vertical: "top", horizontal: "center" }}
          onClose={(_event, reason) => {
            if (reason !== "clickaway") setReplaySearchNotice(null);
          }}
        >
          <Alert severity="info" onClose={() => setReplaySearchNotice(null)} sx={{ width: "100%" }}>
            {replaySearchNotice?.message}
          </Alert>
        </Snackbar>

        {showBulkNotice && bulkImportNotice && (
          <Alert severity={bulkImportNotice.failed || bulkImportNotice.unconfirmed ? "warning" : "success"}
            sx={{ flexShrink: 0, mb: 0.5 }}
            onClose={() => setBulkImportNotice(null)}
            action={canViewBulkDestination ? <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
              <Button color="inherit" size="small" disabled={bulkDestinationBusy} onClick={() => void viewBulkImportDestination()}>
                {bulkDestinationBusy ? "Opening…" : bulkImportNotice.wells.length === 1 ? "View treatments" : "View wells"}
              </Button>
              <Button color="inherit" size="small" onClick={() => setBulkImportNotice(null)}>Dismiss</Button>
            </Stack> : undefined}>
            {bulkImportNoticeText(bulkImportNotice)}
          </Alert>
        )}

        {(loadError || importSuccess) && (
          <Box sx={{ flexShrink: 0, mb: 0.5 }}>
            {loadError && (
              <Alert
                severity="error"
                onClose={() => setLoadError(null)}
              >
                {loadError}
              </Alert>
            )}

            {importSuccess && (
              <Alert
                severity="success"
                onClose={() => setImportSuccess(null)}
              >
                {importSuccess}
              </Alert>
            )}
          </Box>
        )}

        {quickOpenNotice && quickOpenNotice.sessionId === session?.sessionId && section === "recordings" && (
          <Stack spacing={0.5} sx={{ flexShrink: 0, pb: 0.5 }}>
            {quickOpenNotice.warnings.length > 0 && (
              <Alert severity="warning" onClose={() => setQuickOpenNotice(current => current && { ...current, warnings: [] })}>
                {quickOpenNotice.warnings.map((warning, index) => <Typography key={index} variant="body2">{warning}</Typography>)}
              </Alert>
            )}
            {!activeProjectId && !showWellCatalog && quickOpenNotice.match && quickOpenNotice.match.status !== "Unassigned" && (
              <Alert severity="info" action={<Stack direction="row" spacing={0.5}>
                <Button color="inherit" size="small" onClick={() => setShowWellCatalog(true)}>Review well assignment</Button>
                <Button color="inherit" size="small" onClick={() => setQuickOpenNotice(current => current && { ...current, match: null })}>Dismiss</Button>
              </Stack>}>
                {quickOpenNotice.match.status === "Matched" && quickOpenNotice.match.suggestedWell
                  ? `Matching well: ${quickOpenNotice.match.suggestedWell.wellName}. Treatment remains unassigned.`
                  : quickOpenNotice.match.status === "NoMatch"
                    ? `Detected well: ${[quickOpenNotice.match.detectedWellName, quickOpenNotice.match.normalizedApiUwi].filter(Boolean).join(" · ")}. No matching well; assignment is optional.`
                    : "Well identity needs review. Treatment remains unassigned."}
              </Alert>
            )}
          </Stack>
        )}

        {domain === "frac" && session && section === "recordings" && <Box sx={{ pb: 0.5 }}><Button size="small" variant="outlined" onClick={() => setShowWellCatalog(value => !value)}>{showWellCatalog ? "Return to replay" : activeProjectId ? "Treatment list" : "Unassigned recordings"}</Button></Box>}
        {session && (section === "recordings" || retainedWorkspaceSessionId === session.sessionId) && (
          <Box hidden={section !== "recordings" || showWellCatalog} sx={{ display: section === "recordings" && !showWellCatalog ? "flex" : "none", flex: 1, minHeight: 0 }}>
            <RecordingWorkspace
              toolbar={toolbar}
              chart={chart}
              channels={channelPanel}
              revealInspector={initialScanSessionId === session.sessionId}
              revealInspectorRequestId={inspectorRevealRequest}
              overviewTimeline={domain === "frac" ? <TreatmentOverviewTimeline
                key={session.sessionId}
                sampleCount={session.sampleCount}
                sequence={session.currentSample?.sequence ?? 0}
                busy={loading || seeking || breakpointBusy || playbackBusy}
                scan={timelineScan?.sessionId === session.sessionId ? timelineScan : null}
                onSeek={sequence => void handleNavigateToSample(sequence)}
                onFinding={finding => void handleSeek(finding.triggerSequence,
                  finding.scope === "Channel" ? finding.channelId ?? undefined : undefined, false,
                  { startSequence: finding.startSequence, endSequence: finding.endSequence })}
                onViewAnomalies={() => { setInspectorTab(4); revealInspector(); }}
              /> : undefined}
              replayControls={replayControls}
              details={details}
            />
          </Box>
        )}

        {section === "dashboard" ? dashboardView
          : section === "investigations" ? investigationsView
          : section === "reports" ? (
            <ReportsWorkspace key={`${domain}-${activeProjectId ?? "workspace"}-${catalogEpoch}-${projectListRevision}-${bookmarkRevision}`}
              projectId={activeProjectId} projectName={activeProject?.projectName ?? context.projectName}
              activeInvestigationId={context.investigationId} wellScan={wellTriageCache}
              onSelectWell={() => onSelectSection("projects")}
              onOpenTriage={(manual) => { setWellTriageTab(manual ? 1 : 0); onSelectSection("triage"); }}
              onOpenInvestigations={() => onSelectSection("investigations")}
              onOpenInvestigation={handleOpenInvestigation} />
          )
          : section === "triage" ? (
            <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
              {domain === "frac" && activeProjectId
                ? <WellTriageWorkspace key={`${activeProjectId}-${catalogEpoch}`} projectId={activeProjectId} tab={wellTriageTab} onTabChange={setWellTriageTab} cache={wellTriageCache} onCache={setWellTriageCache}
                    onOpened={handleTriageOpen} onBulkImport={() => setBulkImportOpen(true)} showStageForensics={/^Stage Forensics(?: \d+)?$/.test(activeProject?.projectName ?? "")} />
                : <TriageCatalogPanel key={domain === "frac" ? "no-well" : "general"} projectId={null} onOpened={handleTriageOpen}
                    showStageForensics={/^Stage Forensics(?: \d+)?$/.test(activeProject?.projectName ?? "")} />}
            </Box>
          )
          : section === "recordings" ? (
            session && !showWellCatalog ? null : (
              <Box
                sx={{
                  flex: 1,
                  minHeight: 0,
                  overflow: "hidden",
                  display: "flex",
                  flexDirection: "column",
                  p: 1,
                }}
              >
                <RecordingsCatalogPanel
                  key={`${activeProjectId ?? "catalog"}-${catalogEpoch}`}
                  projectId={domain === "frac" ? activeProjectId : null}
                  unassignedOnly={domain === "frac" && !activeProjectId}
                  onAssignmentChanged={notifyProjectsChanged}
                  busy={loading || sampleRecordingBusy || wizardOpen}
                  onImport={() => requestCsvWizardRef.current(null, true)}
                  onBulkImport={domain === "frac" ? () => setBulkImportOpen(true) : undefined}
                  onTrySample={() => void openSampleRecording()}
                  onOpened={(result) => void handleImportSuccess(result)}
                >
                  {(guard, disabled) => (
                    <InvestigationsResumeList
                      busy={disabled}
                      onOpen={(investigationId, projectId) => guard(() => handleOpenInvestigation(investigationId, projectId))}
                    />
                  )}
                </RecordingsCatalogPanel>
              </Box>
            )
          )           : section === "projects" ? projectsView
          : section === "settings" ? settingsView
          : sectionPlaceholder}
      </Box>

      {domain === "frac" && mustangDemoOpen && (
        <MustangDrawDemoDialog onClose={() => setMustangDemoOpen(false)}
          onChanged={() => { notifyProjectsChanged(); setCatalogEpoch(value => value + 1); }}
          onViewWells={() => { setMustangDemoOpen(false); onSelectSection("projects"); }} />
      )}
      {domain === "frac" && (
        <BulkTreatmentImportDialog
          open={bulkImportOpen}
          projectId={activeProjectId}
          wellName={activeProject?.projectName}
          onClose={() => setBulkImportOpen(false)}
          onImported={summary => {
            setBulkImportNotice(summary);
            notifyProjectsChanged();
            setCatalogEpoch(value => value + 1);
          }}
          onOpenWell={openImportedWell}
          onViewWells={() => {
            setBulkImportOpen(false);
            onSelectSection("projects");
          }}
          onReviewWell={() => {
            setBulkImportOpen(false);
            setWellTriageTab(0);
            onSelectSection("triage");
          }}
        />
      )}

      <CsvOpenWizard
        open={wizardOpen}
        treatmentWell={domain === "frac" && wizardConfirmTimestamp && activeProject ? { projectId: activeProject.projectId, name: activeProject.projectName } : undefined}
        initialFile={wizardFile}
        confirmTimestamp={wizardConfirmTimestamp}
        guide={wizardFile?.name === FIRST_INVESTIGATION_FILE}
        sessionReady={
          wizardSessionId !== null
          && session?.sessionId === wizardSessionId
          && !loading
        }
        channels={channels}
        selectedChannelIds={selectedChannelIds}
        onSelectionChange={handleChannelSelectionChange}
        breakpoints={breakpoints}
        compositeBreakpoints={compositeBreakpoints}
        breakpointBusy={breakpointBusy}
        breakpointError={breakpointError}
        onAddBreakpoint={() => {
          setBreakpointDraft(null);
          setBreakpointDialogOpen(true);
        }}
        onAddComposite={() => setCompositeDialogOpen(true)}
        onSetBreakpointEnabled={handleSetBreakpointEnabled}
        onDeleteBreakpoint={handleDeleteBreakpoint}
        onImported={handleWizardImported}
        onQuickOpened={domain === "frac" && !wizardConfirmTimestamp ? finishQuickOpen : undefined}
        onClose={closeCsvWizard}
        onFinish={completeCsvWizard}
      />

      <BookmarkEditorDialog
        open={anomalyBookmark !== null && anomalyBookmark.sessionId === session?.sessionId}
        title="Bookmark anomaly"
        sampleLabel={anomalyBookmark ? "Sample " + anomalyBookmark.sequence + " · " + formatBookmarkTime(anomalyBookmark.timestamp, session?.timestampOrigin ?? "Unix") : undefined}
        initialTitle={anomalyBookmark?.title}
        busy={false}
        onClose={() => setAnomalyBookmark(null)}
        onSave={(title, annotation) => {
          if (!anomalyBookmark || anomalyBookmark.sessionId !== activeSessionIdRef.current) return;
          captureDraftBookmark({ sampleSequence: anomalyBookmark.sequence, timestampNanoseconds: anomalyBookmark.timestamp, title, annotation, channelId: anomalyBookmark.channelId });
          setAnomalyBookmark(null);
        }}
      />

      <BreakpointDialog
        open={breakpointDialogOpen}
        channels={channels}
        plottedChannelIds={selectedChannelIds}
        channelExtents={channelExtents}
        seriesColors={valueSeriesColors}
        busy={breakpointBusy}
        error={breakpointError}
        draft={breakpointDraft}
        timeline={recordingTimeline}
        onClose={() => {
          if (!breakpointBusy) {
            setBreakpointDialogOpen(false);
            setBreakpointDraft(null);
          }
        }}
        onCreate={(request) => handleCreateBreakpoint(request, { breakpointId: breakpointDraft?.breakpointId })}
        onCreateFrozenRow={handleCreateFrozenRowBreakpoint}
        onCreateMissingData={handleCreateMissingDataBreakpoint}
        onCreateTimeline={handleCreateTimelineBreakpoint}
      />

      <CompositeBreakpointDialog
        open={compositeDialogOpen}
        channels={channels}
        plottedChannelIds={selectedChannelIds}
        channelExtents={channelExtents}
        seriesColors={valueSeriesColors}
        busy={breakpointBusy}
        error={breakpointError}
        onClose={() => {
          if (!breakpointBusy) setCompositeDialogOpen(false);
        }}
        onCreate={handleCreateCompositeBreakpoint}
      />

      <SaveInvestigationDialog
        open={saveInvestigationOpen}
        updating={Boolean(context.investigationId)}
        busy={saveInvestigationBusy}
        restrictToActiveProject={domain === "frac" && Boolean(activeProjectId)}
        projects={saveInvestigationProjects}
        projectId={saveInvestigationProjectId}
        newProjectDestination={NEW_PROJECT_DESTINATION}
        newProjectName={saveNewProjectName}
        name={saveInvestigationName}
        description={saveInvestigationDescription}
        recordingName={session?.recordingName}
        error={saveInvestigationError}
        onProjectIdChange={setSaveInvestigationProjectId}
        onNewProjectNameChange={setSaveNewProjectName}
        onNameChange={setSaveInvestigationName}
        onDescriptionChange={setSaveInvestigationDescription}
        onClose={() => {
          if (saveInvestigationBusy) return;
          setSaveInvestigationOpen(false);
          setSaveInvestigationError(null);
          continueAfterSaveRef.current = false;
          abandonPendingNavigation();
          pendingWizardRef.current = null;
          pendingSampleRef.current = false;
        }}
        onSave={() => { void handleSaveInvestigation(); }}
      />

      <ModalDialog
        open={sessionNavDiscardOpen}
        onClose={() => {
          setSessionNavDiscardOpen(false);
          abandonPendingNavigation();
          pendingWizardRef.current = null;
          pendingSampleRef.current = false;
        }}
      >
        <DialogTitle>{pendingProjectChangeRef.current ? "Save investigation before leaving the current treatment?" : domainText("Save investigation before leaving this recording?")}</DialogTitle>
        <DialogContent>
          <DialogContentText>{domainText("The investigation name, bookmarks, notes, breakpoints, or chart layout have unsaved changes. Save, discard, or stay on this recording.")}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setSessionNavDiscardOpen(false);
              abandonPendingNavigation();
              pendingWizardRef.current = null;
              pendingSampleRef.current = false;
            }}
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              setSessionNavDiscardOpen(false);
              continueAfterSaveRef.current = true;
              void openSaveInvestigationDialog();
            }}
          >
            Save and continue
          </Button>
          <Button
            color="warning"
            onClick={() => {
              const pending = pendingSessionNavRef.current;
              const pendingWizard = pendingWizardRef.current;
              setSessionNavDiscardOpen(false);
              finishProjectChange(true);
              pendingSessionNavRef.current = null;
              pendingWizardRef.current = null;
              // A failed replacement should leave the old draft usable.
              // loadRecording clears draft state only on successful adoption.
              if (pending) {
                void runSessionNavigation(pending);
              }
              if (pendingWizard) {
                openCsvWizard(pendingWizard.file, pendingWizard.confirmTimestamp);
              }
              if (pendingSampleRef.current) {
                pendingSampleRef.current = false;
                void launchSampleRef.current();
              }
            }}
          >
            Discard and continue
          </Button>
        </DialogActions>
      </ModalDialog>

      <Snackbar
        open={bookmarkSnackOpen}
        autoHideDuration={4000}
        onClose={(_event, reason) => {
          if (reason !== "clickaway") setBookmarkSnackOpen(false);
        }}
        message={bookmarkSnackMessage}
      />
    </>
  );
}
