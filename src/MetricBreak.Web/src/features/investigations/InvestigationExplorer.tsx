import { useDomainPresentation } from "../../presentation/DomainPresentationProvider";
import { useEffect, useState, type ReactNode } from "react";
import {
  Alert, Box, Button, CircularProgress, Collapse, DialogActions,
  DialogContent,  DialogContentText, DialogTitle, IconButton, List, ListItemButton,
  ListItemText, Stack, TextField, Typography, MenuItem,


} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import { InvestigationChannelCharts, type ChartSelection } from "./InvestigationChannelCharts";
import { InvestigationChartView } from "./InvestigationChartView";
import { InvestigationSourceView } from "./InvestigationSourceView";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import CloudOffOutlinedIcon from "@mui/icons-material/CloudOffOutlined";
import FindInPageOutlinedIcon from "@mui/icons-material/FindInPageOutlined";
import AnalyticsOutlinedIcon from "@mui/icons-material/AnalyticsOutlined";
import BookmarksOutlinedIcon from "@mui/icons-material/BookmarksOutlined";
import AdjustIcon from "@mui/icons-material/Adjust";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import { projectApi } from "../projects/projectApi";
import type { ProjectSummary } from "../projects/projectTypes";
import { CreateProjectDialog } from "../projects/CreateProjectDialog";
import { OpenProjectDialog } from "../projects/OpenProjectDialog";
import { investigationApi, type SavedInvestigationBreakpoint } from "./investigationApi";
import { recordingCatalogApi, type RecordingCatalogItem } from "../recordings/recordingCatalogApi";
import type { InvestigationBookmark, InvestigationSummary } from "./investigationTypes";

type Selection = { projectId: string; projectName: string; item: InvestigationSummary };
type Group = { projectId: string; name: string; items: InvestigationSummary[]; recordings?: RecordingCatalogItem[]; error: string | null; warning: string | null };
type Detail = { description: string; sequence: number; hasBreakpointHit: boolean; bookmarks: InvestigationBookmark[]; breakpoints: SavedInvestigationBreakpoint[] };

interface InvestigationExplorerProps {
  children: ReactNode | ((view: "analysis" | "bookmarks") => ReactNode);
  activeInvestigationName?: string;
  unsavedChanges?: boolean;
  saveBusy?: boolean;
  onSave?: () => void;
  hasSession: boolean;
  activeInvestigationId: string | null;
  activeProjectId: string | null;
  busy: boolean;
  revision: number;
  projectListRevision: number;
  onProjectOpened: (project: ProjectSummary) => void | Promise<void>;
  beforeProjectChange?: () => Promise<boolean>;
  onOpenTreatment?: (recordingId: string, view?: "channels" | "events" | "stages") => Promise<void>;
  sessionId?: string | null;
  selectedChannelIds?: string[];
  breakpointPanel: ReactNode;
  onOpenBreakpoints: (investigationId: string, projectId: string) => void;
  onOpenBookmarks: (investigationId: string, projectId: string) => void;
  onOpen: (investigationId: string, projectId: string) => Promise<void>;
  onListChanged: () => void;
}

const displayName = (item: InvestigationSummary) => item.investigationName || item.recordingName;
const messageFor = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

function InvestigationFolder({ name, icon, children, onSelect, selected = false }: { name: string; icon: ReactNode; children: ReactNode; onSelect?: () => void; selected?: boolean }) {
  const [open, setOpen] = useState(false);
  return <Box sx={{ pl: 4 }}>
    <Button aria-expanded={open} aria-current={selected ? "true" : undefined} onClick={() => { setOpen((value) => !value); onSelect?.(); }}
      startIcon={open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
      sx={{
        justifyContent: "start", textTransform: "none", color: "text.primary", borderRadius: 0.5,
        borderLeft: selected ? 3 : 0, borderColor: "primary.main",
        bgcolor: selected ? "action.selected" : "transparent",
        pl: selected ? 1 : 1.375,
        fontWeight: selected ? 600 : 400,
        "&:hover": { bgcolor: selected ? "action.selected" : "action.hover" },
      }}>
      <Box component="span" sx={{ display: "inline-flex", mr: 1 }}>{icon}</Box>{name}
    </Button>
    <Collapse in={open} unmountOnExit><Box sx={{ pl: 8 }}>{children}</Box></Collapse>
  </Box>;
}

export function InvestigationExplorer({
  children, activeInvestigationName = "Current investigation / draft", unsavedChanges = false,
  hasSession, activeInvestigationId, activeProjectId, busy, revision, projectListRevision,
  sessionId, selectedChannelIds, breakpointPanel, onProjectOpened, beforeProjectChange, onOpenTreatment,
  onOpen, onOpenBreakpoints, onOpenBookmarks, onListChanged,
}: InvestigationExplorerProps) {
  const { domain, text: domainText } = useDomainPresentation();
  const [groups, setGroups] = useState<Group[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ "": true });
  const [expandedTreatments, setExpandedTreatments] = useState<Record<string, boolean>>({});
  const [expandedInvestigations, setExpandedInvestigations] = useState<Record<string, boolean>>({});
  const [draftExpanded, setDraftExpanded] = useState(true);
  const [offlineExpanded, setOfflineExpanded] = useState(true);
  const [projectQuery, setProjectQuery] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(activeProjectId);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [selectionView, setSelectionView] = useState<"details" | "source" | "breakpoints" | "bookmarks" | "charts">("details");
  const [chartSelection, setChartSelection] = useState<ChartSelection | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Selection | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importProjectId, setImportProjectId] = useState("");
  const [zipError, setZipError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<{ investigationId: string; projectId: string | null; name: string } | null>(null);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [openProjectOpen, setOpenProjectOpen] = useState(false);

  useEffect(() => {
    let current = true;
    async function load() {
      setLoading(true);
      setError(null);
      let projects: ProjectSummary[] = [];
      try {
        projects = await projectApi.getOpenProjects();
        if (domain === "frac") projects = projects.filter(project => project.projectId === activeProjectId);
      } catch (err) {
        if (current) setError(messageFor(err, domainText("Unable to load open projects.")));
      }
      let workspaceGroup: Group | null = null;
      try {
        const workspace = domain === "frac" && activeProjectId ? { investigations: [] } : await investigationApi.listWorkspaceInvestigations();
        let missingNames = 0;
        const items = await Promise.all(workspace.investigations.map(async (item) => {
          if (item.investigationName?.trim()) return item;
          try {
            const document = await investigationApi.getInvestigation(item.investigationId, null);
            return { ...item, investigationName: document.metadata?.name?.trim() || item.recordingName };
          } catch {
            missingNames += 1;
            return item;
          }
        }));
        items.sort((a, b) =>
          (b.lastOpenedAtUtc ?? b.exportedAtUtc).localeCompare(a.lastOpenedAtUtc ?? a.exportedAtUtc));
        if (items.length > 0) {
          workspaceGroup = {
            projectId: "",
            name: domainText("No project"),
            items,
            error: null,
            warning: missingNames > 0
              ? `Could not load names for ${missingNames} investigation${missingNames === 1 ? "" : "s"}; recording names are shown instead.`
              : null,
          };
        }
      } catch (err) {
        workspaceGroup = {
          projectId: "",
          name: domainText("No project"),
          items: [],
          error: messageFor(err, "Unable to load investigations."),
          warning: null,
        };
      }
      const sources = projects.map((project) => ({ projectId: project.projectId, name: project.projectName }));
      const results = await Promise.all(sources.map(async (source): Promise<Group> => {
        try {
          const response = await investigationApi.listProjectInvestigations(source.projectId);
          let missingNames = 0;
          const items = await Promise.all(response.investigations.map(async (item) => {
            if (item.investigationName?.trim() && (domain !== "frac" || item.recordingId)) return item;
            try {
              const document = await investigationApi.getInvestigation(item.investigationId, source.projectId);
              return { ...item, recordingId: document.recording?.recordingId ?? item.recordingId, investigationName: document.metadata?.name?.trim() || item.recordingName };
            } catch {
              missingNames += 1;
              return item;
            }
          }));
          items.sort((a, b) =>
            (b.lastOpenedAtUtc ?? b.exportedAtUtc).localeCompare(a.lastOpenedAtUtc ?? a.exportedAtUtc));
          const recordings = domain === "frac" ? (await recordingCatalogApi.list(source.projectId)).recordings : undefined;
          return { ...source, items, recordings, error: null, warning: missingNames > 0
            ? `Could not load names for ${missingNames} investigation${missingNames === 1 ? "" : "s"}; recording names are shown instead.`
            : null };
        } catch (err) {
          return { ...source, items: [], error: messageFor(err, "Unable to load investigations."), warning: null };
        }
      }));
      if (current) {
        setGroups(workspaceGroup ? [...results, workspaceGroup] : results);
        setLoading(false);
      }
    }
    void load();
    return () => { current = false; };
  }, [revision, refresh, projectListRevision, domainText, domain, activeProjectId]);

  useEffect(() => {
    if (!loading && !error && selection && !groups.some((group) => group.projectId === selection.projectId)) {
      setSelection(null);
      setChartSelection(null);
    }
  }, [loading, error, groups, selection]);

  useEffect(() => {
    if (activeProjectId) setSelectedProjectId(activeProjectId);
  }, [activeProjectId]);

  useEffect(() => {
    if (!selection || (selectionView !== "details" && selectionView !== "bookmarks" && selectionView !== "breakpoints")) return;
    let current = true;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    const { projectId, item } = selection;
    void Promise.all([
      investigationApi.getInvestigation(item.investigationId, projectId || null),
      selectionView === "breakpoints" ? Promise.resolve({ bookmarks: [] }) : investigationApi.listBookmarks(item.investigationId, projectId || null),
    ]).then(([document, result]) => {
      if (current) setDetail({
        description: document.metadata?.description?.trim() ?? "",
        sequence: document.session.sequenceNumber,
        hasBreakpointHit: Boolean(document.session.breakpointHit),
        bookmarks: result.bookmarks,
        breakpoints: document.breakpoints ?? [],
      });
    }).catch((err: unknown) => {
      if (current) setDetailError(messageFor(err, "Unable to load investigation details."));
    }).finally(() => { if (current) setDetailLoading(false); });
    return () => { current = false; };
  }, [selection, selectionView, revision, refresh]);

  const activeProjectKey = activeProjectId ?? "";
  const activeSavedGroup = activeInvestigationId
    ? groups.find(group => group.items.some(item => item.investigationId === activeInvestigationId))
    : undefined;
  const isActive = hasSession && selection && selection.item.investigationId === activeInvestigationId &&
    selection.projectId === activeProjectKey;

  async function deleteSelected() {
    if (!deleteTarget || busy || actionBusy || (hasSession &&
      deleteTarget.item.investigationId === activeInvestigationId && deleteTarget.projectId === activeProjectKey)) return;
    setActionBusy(true);
    setDeleteError(null);
    try {
      await investigationApi.deleteProjectInvestigation(deleteTarget.item.investigationId, deleteTarget.projectId);
      setDeleteTarget(null);
      if (selection?.item.investigationId === deleteTarget.item.investigationId && selection.projectId === deleteTarget.projectId)
        setSelection(null);
      setChartSelection(null);
      setRefresh((value) => value + 1);
      onListChanged();
    } catch (err) {
      setDeleteError(messageFor(err, "Unable to delete investigation."));
    } finally {
      setActionBusy(false);
    }
  }

  async function download(kind: "html" | "excel") {
    if (!selection) return;
    setActionBusy(true);
    setDetailError(null);
    try {
      const id = selection.item.investigationId;
      const projectId = selection.projectId || null;
      if (kind === "html") await investigationApi.downloadHtmlReport(id, projectId);
      else await investigationApi.downloadBookmarkWorkbook(id, projectId);
    } catch (err) {
      setDetailError(messageFor(err, "Unable to download the investigation."));
    } finally {
      setActionBusy(false);
    }
  }

  function beginImport() {
    setImportProjectId(groups.some(group => group.projectId === activeProjectId && !group.error) ? activeProjectId ?? "" : "");
    setImportFile(null);
    setZipError(null);
    setImportNotice(null);
    setImportOpen(true);
  }

  async function importZip() {
    if (!importFile || actionBusy || busy) return;
    setZipError(null);
    if (importFile.size === 0 || importFile.size > 512 * 1024 * 1024) {
      setZipError("Choose a non-empty ZIP of at most 512 MiB.");
      return;
    }
    setActionBusy(true);
    try {
      const imported = await investigationApi.importZip(importFile, importProjectId || null);
      const key = imported.projectId ?? "";
      setExpanded(previous => ({ ...previous, [key]: true }));
      setSelectedProjectId(key);
      setOfflineExpanded(true);
      setProjectQuery("");
      setImportOpen(false);
      setImportFile(null);
      setImportNotice(`Imported "${imported.investigationName}". Open the new copy in the investigation tree.`);
      setRefresh(value => value + 1);
      onListChanged();
    } catch (err) {
      setZipError(messageFor(err, "Unable to import the investigation ZIP."));
    } finally {
      setActionBusy(false);
    }
  }

  function beginShare(investigationId: string, projectId: string | null, name: string) {
    setZipError(null);
    setShareTarget({ investigationId, projectId, name });
  }

  async function shareZip() {
    if (!shareTarget || busy || actionBusy) return;
    setZipError(null);
    setActionBusy(true);
    try {
      await investigationApi.downloadZip(shareTarget.investigationId, shareTarget.projectId);
      setShareTarget(null);
    } catch (err) {
      setZipError(messageFor(err, "Unable to download the investigation ZIP."));
    } finally {
      setActionBusy(false);
    }
  }

  function entries(items: Selection[], allowExpansion = false) {
    return <List dense disablePadding>{items.map((entry) => {
      const key = `${entry.projectId}:${entry.item.investigationId}`;
      const isCurrent = Boolean(sessionId && entry.item.investigationId === activeInvestigationId && entry.projectId === activeProjectKey);
      const open = expandedInvestigations[key] ?? isCurrent;
      return <li key={key}>
        <Box sx={{ display: "flex", alignItems: "center" }}>
          {allowExpansion && <IconButton size="small" aria-label={`${open ? "Collapse" : "Expand"} investigation`}
            aria-describedby={`investigation-${key}`} title={`${open ? "Collapse" : "Expand"} ${displayName(entry.item)}`}
            aria-expanded={open} onClick={() => setExpandedInvestigations((previous) => ({ ...previous, [key]: !open }))}>
            {open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
          </IconButton>}
          <ListItemButton
            onClick={() => { setChartSelection(null); setSelectionView("details"); setSelection(entry); }}
          >
            <FindInPageOutlinedIcon color="primary" fontSize="small" sx={{ mr: 1 }} />
            <ListItemText primary={displayName(entry.item)} secondary={isCurrent ? `Editing${unsavedChanges ? " · Unsaved changes" : ""}` : undefined}
              slotProps={{ primary: { noWrap: true, id: allowExpansion ? `investigation-${key}` : undefined } }} />
          </ListItemButton>
          <IconButton size="small" color="error" aria-label="Delete investigation from tree"
            aria-describedby={`investigation-${key}`}
            title={hasSession && entry.item.investigationId === activeInvestigationId && entry.projectId === activeProjectKey
              ? "The active investigation cannot be deleted here." : "Delete investigation"}
            disabled={busy || actionBusy || (hasSession && entry.item.investigationId === activeInvestigationId && entry.projectId === activeProjectKey)}
            onClick={() => { setDeleteError(null); setDeleteTarget(entry); }}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Box>
        {allowExpansion && open && <>
          <Box sx={{ pl: 7 }}>
            <Button
              aria-current={selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "details" ? "true" : undefined}
              sx={{
                justifyContent: "start", textTransform: "none", color: "text.primary",
                borderLeft: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "details" ? 3 : 0,
                borderColor: "primary.main", borderRadius: 0.5,
                bgcolor: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "details" ? "action.selected" : "transparent",
                pl: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "details" ? 1 : 1.375,
                fontWeight: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "details" ? 600 : 400,
              }}
              onClick={() => { setChartSelection(null); setSelectionView("details"); setSelection(entry); }}>
              <AnalyticsOutlinedIcon color="primary" fontSize="small" sx={{ mr: 1 }} />Analysis
            </Button>
          </Box>
          <Box sx={{ pl: 7 }}>
            <Button
              aria-current={selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "bookmarks" ? "true" : undefined}
              sx={{
                justifyContent: "start", textTransform: "none", color: "text.primary",
                borderLeft: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "bookmarks" ? 3 : 0,
                borderColor: "primary.main", borderRadius: 0.5,
                bgcolor: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "bookmarks" ? "action.selected" : "transparent",
                pl: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "bookmarks" ? 1 : 1.375,
                fontWeight: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "bookmarks" ? 600 : 400,
              }}
              onClick={() => { setChartSelection(null); setSelectionView("bookmarks"); setSelection(entry); }}>
              <BookmarksOutlinedIcon color="primary" fontSize="small" sx={{ mr: 1 }} />Bookmarks
            </Button>
          </Box>
          <Box sx={{ pl: 7 }}>
            <Button
              disabled={busy}
              aria-current={selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "breakpoints" ? "true" : undefined}
              sx={{
                justifyContent: "start", textTransform: "none", color: "text.primary",
                borderLeft: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "breakpoints" ? 3 : 0,
                borderColor: "primary.main", borderRadius: 0.5,
                bgcolor: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "breakpoints" ? "action.selected" : "transparent",
                pl: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "breakpoints" ? 1 : 1.375,
                fontWeight: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "breakpoints" ? 600 : 400,
              }}
              onClick={() => {
                setChartSelection(null);
                setSelectionView("breakpoints");
                setSelection(entry);
              }}>
              <AdjustIcon color="error" fontSize="small" sx={{ mr: 1 }} />Breakpoints
            </Button>
          </Box>
          <InvestigationChannelCharts key={`${key}:${revision}:${refresh}`}
            selected={Boolean(chartSelection && selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId)}
            activeChartSelection={chartSelection && selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId ? chartSelection : null}
            sessionId={isCurrent ? sessionId ?? undefined : undefined} selectedChannelIds={isCurrent ? selectedChannelIds : undefined}
            investigationId={entry.item.investigationId} projectId={entry.projectId} disabled={busy}
            onSelect={(chart) => { setSelection(entry); setSelectionView("charts"); setChartSelection(chart); }} />
          <InvestigationFolder name="Source" selected={selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "source"} icon={<DescriptionOutlinedIcon color="action" fontSize="small" />}
            onSelect={() => { setChartSelection(null); setSelectionView("source"); setSelection(entry); }}>
            <Button
              aria-current={selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "source" ? "true" : undefined}
              sx={{
                justifyContent: "start", textAlign: "left", textTransform: "none", overflowWrap: "anywhere",
                minWidth: 0, maxWidth: "100%", borderRadius: 0.5,
                borderLeft: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "source" ? 3 : 0,
                borderColor: "primary.main",
                bgcolor: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "source" ? "action.selected" : "transparent",
                pl: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "source" ? 1 : 1.375,
                fontWeight: selection?.item.investigationId === entry.item.investigationId && selection.projectId === entry.projectId && selectionView === "source" ? 600 : 400,
              }}
              onClick={() => { setChartSelection(null); setSelectionView("source"); setSelection(entry); }}>{entry.item.recordingName}</Button>
          </InvestigationFolder>
        </>}
      </li>;
    })}</List>;
  }

  return (
    <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: { xs: "column", md: "row" }, gap: 2, p: { xs: 0.5, md: 1 }, overflow: "hidden" }}>
      <Box component="nav" aria-label="Investigation explorer" sx={{ flex: { xs: "0 1 auto", md: "0 0 360px" }, minHeight: 0, maxHeight: { xs: 320, md: "100%" }, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <Stack spacing={1} sx={{ flexShrink: 0, pb: 1 }}>
          <Button
            fullWidth
            onClick={() => setOfflineExpanded((value) => !value)}
            aria-expanded={offlineExpanded}
            startIcon={offlineExpanded ? <ExpandMoreIcon /> : <ChevronRightIcon />}
            sx={{ justifyContent: "flex-start", textTransform: "none", px: 0.5 }}
          >
            <CloudOffOutlinedIcon color="primary" fontSize="small" sx={{ mr: 1 }} />
            Offline
          </Button>
          <Button variant="outlined" size="small" disabled={busy || actionBusy || loading}
            onClick={beginImport}>Import investigation ZIP</Button>
          {importNotice && <Alert severity="success" onClose={() => setImportNotice(null)}>{importNotice}</Alert>}
          <TextField
            size="small"
            label={domainText("Search Projects")}
            value={projectQuery}
            onChange={(event) => setProjectQuery(event.target.value)}
            fullWidth
          />
        </Stack>
        <Stack role="region" aria-label="Investigation tree items" spacing={1} sx={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto" }}>
          <Collapse in={offlineExpanded} sx={{ flexShrink: 0 }}>
          {hasSession && !activeInvestigationId && <>
            <Box sx={{ display: "flex", alignItems: "center" }}>
              <IconButton size="small" aria-label={`${draftExpanded ? "Collapse" : "Expand"} channels for current investigation`} aria-expanded={draftExpanded}
                onClick={() => setDraftExpanded((value) => !value)}>{draftExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}</IconButton>
              <Button variant={!selection && !chartSelection ? "contained" : "outlined"} onClick={() => { setChartSelection(null); setSelection(null); }}>Current investigation / draft</Button>
            </Box>
            {draftExpanded && sessionId && <InvestigationChannelCharts sessionId={sessionId} selectedChannelIds={selectedChannelIds}
              disabled={busy} onSelect={(chart) => { setSelection(null); setChartSelection(chart); }} />}
          </>}
          {error && <Alert severity="error">{error}</Alert>}
          {loading && <CircularProgress size={24} aria-label="Loading investigations" />}
          {!loading && !error && groups.length === 0 && <Stack spacing={1} sx={{ p: 1 }}>
            <Typography>No saved investigations yet.</Typography>
            <Typography variant="body2" color="text.secondary">{domainText("Import a CSV to investigate it without a project, or create or open a project to organize work.")}</Typography>
            <Stack direction="row" spacing={1}>
              <Button variant="contained" onClick={() => setCreateProjectOpen(true)}>{domainText("New project")}</Button>
              <Button variant="outlined" onClick={() => setOpenProjectOpen(true)}>{domainText("Open project")}</Button>
            </Stack>
          </Stack>}
          {groups
            .filter((group) => group.name.toLowerCase().includes(projectQuery.trim().toLowerCase()))
            .map((group) => {
            const groupEntries = group.items.map((item) => ({ projectId: group.projectId, projectName: group.name, item }));
            const expansionKey = group.projectId;
            const open = expanded[expansionKey] ?? group.projectId === activeProjectId;
            const isSelectedProject = selectedProjectId === group.projectId;
            return <Box component="section" aria-label={group.name} key={group.projectId} sx={{ flexShrink: 0 }}>
              <Box sx={{ position: "sticky", top: 0, zIndex: 1, bgcolor: "background.default" }}>
                <Button fullWidth
                  onClick={() => {
                    setSelectedProjectId(group.projectId);
                    setExpanded((previous) => ({ ...previous, [expansionKey]: !open }));
                  }}
                  aria-expanded={open}
                  aria-current={isSelectedProject ? "true" : undefined}
                  startIcon={open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
                  sx={{
                    justifyContent: "flex-start",
                    textTransform: "none",
                    borderLeft: isSelectedProject ? 3 : 0,
                    borderColor: "primary.main",
                    borderRadius: 0.5,
                    bgcolor: isSelectedProject ? "action.selected" : "transparent",
                    pl: isSelectedProject ? 1 : 1.375,
                    fontWeight: isSelectedProject ? 600 : 400,
                    "&:hover": { bgcolor: isSelectedProject ? "action.selected" : "action.hover" },
                  }}>
                  <AccountTreeOutlinedIcon color="primary" fontSize="small" sx={{ mr: 1 }} />
                  {group.name}{group.error ? " (unavailable)" : ` (${group.recordings?.length ?? group.items.length})`}
                </Button>
              </Box>
              {group.error && <Alert severity="error">{group.error}</Alert>}
              {group.warning && <Alert severity="warning">{group.warning}</Alert>}
              <Collapse in={open}>
                {!group.error && (domain === "frac" && group.recordings ? <>
                  {group.recordings.length === 0 && <Typography variant="caption" color="text.secondary" sx={{ pl: 2 }}>No treatments yet.</Typography>}
                  {group.recordings.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map(recording => {
                    const treatmentEntries = groupEntries.filter(entry => entry.item.recordingId === recording.recordingId);
                    const key = `${group.projectId}:${recording.recordingId}`;
                    const treatmentOpen = expandedTreatments[key] ?? treatmentEntries.some(entry => entry.item.investigationId === activeInvestigationId);
                    return <Box key={key} sx={{ pl: 2 }}>
                      <Box sx={{ display: "flex", alignItems: "center" }}>
                        <IconButton size="small" aria-label={`${treatmentOpen ? "Collapse" : "Expand"} treatment ${recording.name}`}
                          aria-expanded={treatmentOpen} onClick={() => setExpandedTreatments(value => ({ ...value, [key]: !treatmentOpen }))}>
                          {treatmentOpen ? <ExpandMoreIcon /> : <ChevronRightIcon />}
                        </IconButton>
                        <Button size="small" disabled={busy} onClick={() => void onOpenTreatment?.(recording.recordingId)}
                          sx={{ minWidth: 0, textTransform: "none", justifyContent: "flex-start" }}>{recording.name}</Button>
                      </Box>
                      <Collapse in={treatmentOpen} unmountOnExit>
                        <Stack sx={{ pl: 3, alignItems: "flex-start" }}>
                          {(["channels", "events", "stages"] as const).map(view => <Button key={view} size="small" disabled={busy}
                            sx={{ textTransform: "none" }} onClick={() => void onOpenTreatment?.(recording.recordingId, view)}>
                            {view === "channels" ? "Channels" : view === "events" ? "Events" : "Treatment stages"}
                          </Button>)}
                        </Stack>
                        <Typography variant="caption" sx={{ pl: 4 }}>Investigations ({treatmentEntries.length})</Typography>
                        <Box sx={{ pl: 2 }}>{entries(treatmentEntries, true)}</Box>
                      </Collapse>
                    </Box>;
                  })}
                  {groupEntries.some(entry => !group.recordings!.some(recording => recording.recordingId === entry.item.recordingId)) && <>
                    <Typography variant="caption" sx={{ pl: 2 }}>Unlinked investigations</Typography>
                    {entries(groupEntries.filter(entry => !group.recordings!.some(recording => recording.recordingId === entry.item.recordingId)), true)}
                  </>}
                </> : groupEntries.length > 0 ? entries(groupEntries, true) :
                  <Typography variant="caption" color="text.secondary" sx={{ pl: 2 }}>No saved investigations.</Typography>)}
              </Collapse>
            </Box>;
          })}
          {!loading && !error && groups.length > 0 && projectQuery.trim() && groups.every((group) =>
            !group.name.toLowerCase().includes(projectQuery.trim().toLowerCase())) && (
              <Typography variant="caption" color="text.secondary" sx={{ pl: 2 }}>{domainText("No matching projects.")}</Typography>
            )}
          </Collapse>
        </Stack>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {hasSession ? (
          <Stack spacing={1} sx={{ flexShrink: 0, p: 1, borderBottom: 1, borderColor: "divider" }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
              <Typography role="status" variant="subtitle2">
                Investigation - {activeInvestigationName}
              </Typography>
              {activeInvestigationId && activeSavedGroup && <Button size="small" variant="outlined"
                disabled={busy || actionBusy}
                onClick={() => beginShare(activeInvestigationId, activeSavedGroup.projectId || null, activeInvestigationName)}>
                Export ZIP
              </Button>}
            </Stack>
          </Stack>
        ) : null}
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        <Box sx={{ display: !chartSelection && (!selection || ((selectionView === "bookmarks" || selectionView === "details") && isActive)) ? "block" : "none" }}>
          {hasSession ? typeof children === "function" ? children(selectionView === "bookmarks" && isActive ? "bookmarks" : "analysis") : children
            : <Typography color="text.secondary" sx={{ p: 2 }}>{domainText("Select an investigation to preview it, or open a recording to start a draft.")}</Typography>}
        </Box>
        {chartSelection && <InvestigationChartView selection={chartSelection} />}
        {selection && !chartSelection && selectionView === "bookmarks" && !isActive && <Stack spacing={1} sx={{ p: 1 }}>
          <Typography variant="h6">Bookmarks · {displayName(selection.item)}</Typography>
          <Button variant="contained" disabled={busy} onClick={() => onOpenBookmarks(selection.item.investigationId, selection.projectId)}>Open investigation to add or edit bookmarks</Button>
          {detailError && <Alert severity="error">{detailError}</Alert>}
          {detailLoading && <CircularProgress aria-label="Loading bookmarks" />}
          {detail && (detail.bookmarks.length === 0 ? <Typography>Bookmark an interesting sample to return to it later and preserve investigation evidence.</Typography> :
            <List dense>{detail.bookmarks.map(bookmark => <li key={bookmark.bookmarkId}>
              <ListItemText primary={bookmark.title?.trim() || `Sample ${bookmark.sampleSequence.toLocaleString()}`}
                secondary={`Sample ${bookmark.sampleSequence.toLocaleString()}${bookmark.annotation ? ` · ${bookmark.annotation}` : ""}`} />
            </li>)}</List>)}
        </Stack>}
        {selection && !chartSelection && selectionView === "breakpoints" && <Box sx={{ p: 1 }}>
          {isActive ? breakpointPanel : <Stack spacing={1}>
            <Button variant="contained" disabled={busy} onClick={() => onOpenBreakpoints(selection.item.investigationId, selection.projectId)}>Open investigation to add or edit breakpoints</Button>
            {detailError && <Alert severity="error">{detailError}</Alert>}
            {detailLoading && <CircularProgress aria-label="Loading investigation breakpoints" />}
            {detail && (detail.breakpoints.length === 0 ? <Typography>No breakpoints configured.</Typography> :
              <List dense>{detail.breakpoints.map(rule => <li key={rule.breakpointId}>
                <ListItemText primary={rule.conditions?.length ? `Composite · ${rule.operator}` : `${rule.channelName} · ${rule.operator.replace(/([a-z])([A-Z])/g, "$1 $2")} · ${rule.value ?? rule.threshold}`}
                  secondary={`${rule.isEnabled ? "Enabled" : "Disabled"}${rule.conditions?.length ? ` · ${rule.conditions.map(condition => `${condition.channelName} ${condition.operator} ${condition.value ?? condition.threshold}`).join("; ")}` : ""}`} />
              </li>)}</List>)}
          </Stack>}
        </Box>}
        {selection && !chartSelection && selectionView === "source" && <InvestigationSourceView
          key={`${selection.projectId}:${selection.item.investigationId}`}
          investigationId={selection.item.investigationId} projectId={selection.projectId} recordingName={selection.item.recordingName} />}
        {selection && !chartSelection && selectionView === "details" && !isActive && <Stack spacing={1.5} sx={{ p: 1 }}>
          <Typography variant="h6">{displayName(selection.item)}</Typography>
          <Typography variant="body2" color="text.secondary">{selection.projectName} · {selection.item.recordingName}</Typography>
          <Alert severity="info">{domainText("Preview of the saved investigation. Open it to edit or navigate its bookmarks; unsaved changes in the current recording are not included here.")}</Alert>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
            <Button variant="contained" disabled={busy || actionBusy} onClick={() => void onOpen(selection.item.investigationId, selection.projectId)}>Open investigation</Button>
            <Button variant="outlined" disabled={busy || actionBusy}
              onClick={() => beginShare(selection.item.investigationId, selection.projectId || null, displayName(selection.item))}>
              Export selected ZIP
            </Button>
            <Button disabled={busy || actionBusy} title="Download engineering report; print or save as PDF in your browser" onClick={() => void download("html")}>HTML report</Button>
            <Button disabled={busy || actionBusy || !(detail && (detail.bookmarks.length > 0 || detail.hasBreakpointHit))} onClick={() => void download("excel")}>Excel</Button>
            <Button color="error" disabled={busy || actionBusy || Boolean(isActive)} onClick={() => { setDeleteError(null); setDeleteTarget(selection); }}>Delete investigation</Button>
          </Stack>
          {detailError && <Alert severity="error">{detailError}</Alert>}
          {detailLoading && <CircularProgress size={24} aria-label="Loading investigation details" />}
          {detail && <>
            <Typography variant="body2">{detail.description || "No description."}</Typography>
            <Typography variant="body2">Saved replay position: sample {detail.sequence.toLocaleString()}</Typography>
            <Typography variant="subtitle2">Bookmarks ({detail.bookmarks.length})</Typography>
            {detail.bookmarks.length === 0 ? <Typography variant="body2" color="text.secondary">Bookmark an interesting sample to return to it later and preserve investigation evidence.</Typography> :
              <List dense>{detail.bookmarks.map((bookmark) => <li key={bookmark.bookmarkId}>
                <ListItemText primary={bookmark.title?.trim() || `Sample ${bookmark.sampleSequence.toLocaleString()}`}
                  secondary={`Sample ${bookmark.sampleSequence.toLocaleString()}${bookmark.annotation ? ` · ${bookmark.annotation}` : ""}`} />
              </li>)}</List>}
          </>}
              </Stack>}
        </Box>
      </Box>
            <CreateProjectDialog open={createProjectOpen} onClose={() => setCreateProjectOpen(false)} beforeChange={beforeProjectChange} onCreated={onProjectOpened} />
            <OpenProjectDialog open={openProjectOpen} onClose={() => setOpenProjectOpen(false)} beforeChange={beforeProjectChange} onOpened={onProjectOpened} />
            <ModalDialog open={shareTarget !== null} onClose={() => !actionBusy && setShareTarget(null)}>
              <DialogTitle>Export investigation ZIP</DialogTitle>
              <DialogContent>
                <DialogContentText>
                  Export the last saved revision of "{shareTarget?.name}{domainText("\" and its entire original CSV recording. Unsaved changes are not included. The ZIP contains operational data and notes; share it only with authorized recipients.")}</DialogContentText>
                {zipError && <Alert severity="error" sx={{ mt: 2 }}>{zipError}</Alert>}
              </DialogContent>
              <DialogActions>
                <Button disabled={actionBusy} onClick={() => setShareTarget(null)}>Cancel</Button>
                <Button variant="contained" disabled={busy || actionBusy} onClick={() => void shareZip()}>
                  {actionBusy ? "Preparing ZIP…" : "Download ZIP"}
                </Button>
              </DialogActions>
            </ModalDialog>
            <ModalDialog open={importOpen} onClose={() => !actionBusy && setImportOpen(false)}>
              <DialogTitle>Import investigation ZIP</DialogTitle>
              <DialogContent>
                <Stack spacing={2} sx={{ pt: 1 }}>
                  <DialogContentText>{domainText("Choose a ZIP exported by MetricBreak. A new independent investigation and recording will be saved in the destination.")}</DialogContentText>
                  <TextField select fullWidth size="small" label={domainText("Destination project")} value={importProjectId}
                    disabled={actionBusy} onChange={event => setImportProjectId(event.target.value)}>
                    {(domain !== "frac" || !activeProjectId) && <MenuItem value="">{domainText("No project")}</MenuItem>}
                    {groups.filter(group => group.projectId && !group.error).map(group =>
                      <MenuItem key={group.projectId} value={group.projectId}>{group.name}</MenuItem>)}
                  </TextField>
                  <Button component="label" variant="outlined" disabled={actionBusy}>
                    {importFile?.name ?? "Choose ZIP"}
                    <input hidden type="file" accept=".zip,application/zip" aria-label="Investigation ZIP file"
                      onChange={event => { setImportFile(event.target.files?.[0] ?? null); setZipError(null); }} />
                  </Button>
                  {zipError && <Alert severity="error">{zipError}</Alert>}
                </Stack>
              </DialogContent>
              <DialogActions>
                <Button disabled={actionBusy} onClick={() => setImportOpen(false)}>Cancel</Button>
                <Button variant="contained" disabled={busy || actionBusy || !importFile} onClick={() => void importZip()}>
                  {actionBusy ? "Importing…" : "Import ZIP"}
                </Button>
              </DialogActions>
            </ModalDialog>
            <ModalDialog open={deleteTarget !== null} onClose={() => !actionBusy && setDeleteTarget(null)}>
              <DialogTitle>Delete investigation?</DialogTitle>
              <DialogContent>
                <DialogContentText>{deleteTarget && <>Remove "{displayName(deleteTarget.item)}" from {deleteTarget.projectName}. This cannot be undone.</>}</DialogContentText>
                {deleteError && <Alert severity="error" sx={{ mt: 2 }}>{deleteError}</Alert>}
              </DialogContent>
              <DialogActions><Button disabled={actionBusy} onClick={() => setDeleteTarget(null)}>Cancel</Button><Button color="error" disabled={busy || actionBusy} onClick={() => void deleteSelected()}>Delete</Button></DialogActions>
            </ModalDialog>
          </Box>
  );
}
