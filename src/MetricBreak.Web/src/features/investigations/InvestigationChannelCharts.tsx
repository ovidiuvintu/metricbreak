import { useEffect, useState } from "react";
import { Alert, Button, CircularProgress, Collapse, Stack, Typography } from "@mui/material";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { apiRequest } from "../../shared/api/httpClient";

const chartUnderlineColor = "#38BDF8";

export interface Overview {
  totalSamples: number;
  channelColorRoster?: { channelId: string; name: string }[] | null;
  discontinuities?: { previousSequence: number; nextSequence: number }[];
  channels: { channelId: string; name: string; unit: string | null; valueType: string; values?: (number | null)[] }[];
}

export interface ChartSelection {
  url: string;
  channelId: string | null;
  channelName: string | null;
}

interface Props {
  selected?: boolean;
  activeChartSelection?: ChartSelection | null;
  sessionId?: string;
  selectedChannelIds?: string[];
  investigationId?: string;
  projectId?: string;
  onSelect: (selection: ChartSelection) => void;
  disabled: boolean;
}

export function InvestigationChannelCharts({ selected = false, activeChartSelection = null, sessionId, selectedChannelIds, investigationId, projectId, onSelect, disabled }: Props) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [localChartSelection, setLocalChartSelection] = useState<ChartSelection | null>(null);
  const currentChartSelection = activeChartSelection ?? localChartSelection;
  const ids = (selectedChannelIds ?? []).join(",");
  const projectQuery = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
  const url = sessionId
    ? `/api/sessions/${encodeURIComponent(sessionId)}/channel-overview?channelIds=${encodeURIComponent(ids)}`
    : `/api/investigations/${encodeURIComponent(investigationId ?? "")}/channel-overview${projectQuery}`;

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setOverview(null);
    setError(null);
    setLoading(true);
    void apiRequest<Overview>(url, { signal: controller.signal }).then((result) => {
      if (current) setOverview(result);
    }).catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : "Unable to load charts.");
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [url]);

  return <Stack sx={{ pl: 2 }}>
    <Button disabled={disabled} aria-expanded={expanded} aria-current={selected ? "true" : undefined} onClick={() => {
      setExpanded((value) => !value);
      const chart = { url, channelId: null, channelName: null };
      setLocalChartSelection(chart);
      onSelect(chart);
    }}
      startIcon={expanded ? <ExpandMoreIcon /> : <ChevronRightIcon />}
      sx={{
        justifyContent: "start", textTransform: "none", color: "text.primary", borderRadius: 0.5,
        borderLeft: selected ? 3 : 0, borderColor: "primary.main",
        bgcolor: selected ? "action.selected" : "transparent",
        pl: selected ? 1 : 1.375,
        fontWeight: selected ? 600 : 400,
        "&:hover": { bgcolor: selected ? "action.selected" : "action.hover" },
      }}>
      <ShowChartIcon color="primary" fontSize="small" sx={{ mr: 1 }} />Charts
    </Button>
    <Collapse in={expanded} unmountOnExit><Stack sx={{ pl: 4 }}>
      {loading ? <CircularProgress size={18} aria-label="Loading charts" /> : error ? <Alert severity="error">{error}</Alert> :
        !overview?.channels.length ? <Typography variant="caption">No selected channels.</Typography> : <>
          <Button disabled={disabled} startIcon={<ShowChartIcon fontSize="small" />} onClick={() => {
              const chart = { url, channelId: null, channelName: null };
              setLocalChartSelection(chart);
              onSelect(chart);
            }}
            aria-current={currentChartSelection?.channelId === null ? "true" : undefined}
            sx={{
              justifyContent: "start", textTransform: "none", borderRadius: 0,
              borderBottom: currentChartSelection?.channelId === null ? 2 : 0, borderColor: chartUnderlineColor,
              fontWeight: currentChartSelection?.channelId === null ? 600 : 400,
            }}>All selected channels</Button>
          {overview.channels.map((channel) => {
            const isSelected = currentChartSelection?.channelId === channel.channelId;
            return <Button key={channel.channelId} disabled={disabled} startIcon={<ShowChartIcon fontSize="small" />} onClick={() => {
              const chart = { url, channelId: channel.channelId, channelName: channel.name };
              setLocalChartSelection(chart);
              onSelect(chart);
            }}
              aria-current={isSelected ? "true" : undefined}
              sx={{
                justifyContent: "start", textTransform: "none", borderRadius: 0,
                borderBottom: isSelected ? 2 : 0, borderColor: chartUnderlineColor,
                fontWeight: isSelected ? 600 : 400,
              }}>{channel.name}{channel.unit ? ` (${channel.unit})` : ""}</Button>;
          })}
        </>}
    </Stack></Collapse>
  </Stack>;
}
