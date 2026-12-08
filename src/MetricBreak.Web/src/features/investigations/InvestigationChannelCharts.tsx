import { useEffect, useState } from "react";
import { Alert, Button, CircularProgress, Collapse, Stack, Typography } from "@mui/material";
import { apiRequest } from "../../shared/api/httpClient";

export interface Overview {
  totalSamples: number;
  channels: { channelId: string; name: string; unit: string | null; valueType: string; values?: (number | null)[] }[];
}

export interface ChartSelection {
  url: string;
  channelName: string | null;
}

interface Props {
  sessionId?: string;
  selectedChannelIds?: string[];
  investigationId?: string;
  projectId?: string;
  onSelect: (selection: ChartSelection) => void;
  disabled: boolean;
}

export function InvestigationChannelCharts({ sessionId, selectedChannelIds, investigationId, projectId, onSelect, disabled }: Props) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(true);
  const ids = (selectedChannelIds ?? []).join(",");
  const url = sessionId
    ? `/api/sessions/${encodeURIComponent(sessionId)}/channel-overview?channelIds=${encodeURIComponent(ids)}`
    : `/api/investigations/${encodeURIComponent(investigationId ?? "")}/channel-overview?projectId=${encodeURIComponent(projectId ?? "")}`;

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

  if (loading) return <CircularProgress size={18} aria-label="Loading charts" />;
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!overview?.channels.length) return <Typography variant="caption">No selected channels.</Typography>;
  return <Stack spacing={0.5} sx={{ pl: 2 }}>
    <Button aria-expanded={expanded} onClick={() => setExpanded((value) => !value)} sx={{ justifyContent: "start", textTransform: "none" }}>Charts</Button>
    <Collapse in={expanded}><Stack sx={{ pl: 2 }}>
      <Button disabled={disabled} onClick={() => onSelect({ url, channelName: null })} sx={{ justifyContent: "start", textTransform: "none" }}>All selected channels</Button>
      {overview.channels.map((channel) => <Button key={channel.channelId} disabled={disabled} onClick={() => onSelect({ url, channelName: channel.name })}
        sx={{ justifyContent: "start", textTransform: "none" }}>{channel.name}{channel.unit ? ` (${channel.unit})` : ""}</Button>)}
    </Stack></Collapse>
  </Stack>;
}
