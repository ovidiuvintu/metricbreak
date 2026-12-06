import { useState } from "react";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Collapse,
  Stack,
  Typography,
} from "@mui/material";

import { analysisApi } from "../analysis/analysisApi";
import type { EventAnalysis } from "../analysis/analysisTypes";
import { recordingApi } from "./recordingApi";
import { formatChange, selectHitChanges } from "./hitChange";

interface HitChangePanelProps {
  sessionId: string;
  hitSequence: number;
  breakpointChannelIds: string[];
  watchedChannelIds: string[];
  onJumpToSample: (sequence: number) => void;
  onBookmark: (payload: {
    sequence: number;
    timestampNanoseconds: string;
    title: string;
    annotation: string;
  }) => void;
}

export function HitChangePanel({
  sessionId,
  hitSequence,
  breakpointChannelIds,
  watchedChannelIds,
  onJumpToSample,
  onBookmark,
}: HitChangePanelProps) {
  const [open, setOpen] = useState(false);
  const [analysis, setAnalysis] = useState<EventAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bookmarking, setBookmarking] = useState(false);

  const changes = analysis
    ? selectHitChanges(analysis.immediateChanges, breakpointChannelIds, watchedChannelIds)
    : [];
  const preceding = analysis?.precedingSequence ?? null;

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next || analysis || loading) return;
    setLoading(true);
    setError(null);
    try {
      setAnalysis(await analysisApi.getEvent(sessionId, hitSequence, 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to compare the previous sample.");
    } finally {
      setLoading(false);
    }
  }

  async function bookmark() {
    if (preceding == null || bookmarking) return;
    setBookmarking(true);
    setError(null);
    try {
      const range = await recordingApi.getSamples(sessionId, preceding, 1);
      const timestamp = range.samples[0]?.timestampNanoseconds;
      if (!timestamp) {
        setError("The previous sample has no timestamp to bookmark.");
        return;
      }
      const annotation = changes.length === 0
        ? "No watched channel changed."
        : changes.map(formatChange).join("; ");
      onBookmark({
        sequence: preceding,
        timestampNanoseconds: timestamp,
        title: `Before sample ${hitSequence.toLocaleString()}`,
        annotation,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to bookmark this change.");
    } finally {
      setBookmarking(false);
    }
  }

  return (
    <Box sx={{ flex: { sm: "0 1 360px" }, minWidth: { sm: 240 } }}>
      <Button
        size="small"
        variant="outlined"
        color="inherit"
        fullWidth
        aria-expanded={open}
        onClick={() => void toggle()}
        endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
        sx={{ justifyContent: "space-between", textTransform: "none", minHeight: 40 }}
      >
        What changed before this hit?
      </Button>
      <Collapse in={open}>
        <Stack spacing={1} sx={{ mt: 0.5, p: 1, border: 1, borderColor: "divider", borderRadius: 1 }}>
          {loading && <CircularProgress size={18} aria-label="Comparing the previous sample" />}
          {error && <Alert severity="error">{error}</Alert>}
          {analysis && preceding == null && (
            <Typography variant="body2" color="text.secondary">
              This is the first sample, so nothing precedes it.
            </Typography>
          )}
          {analysis && preceding != null && changes.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              No watched channel changed before this hit.
            </Typography>
          )}
          {changes.length > 0 && (
            <Stack spacing={0.25} sx={{ maxHeight: 160, overflowY: "auto" }}>
              {changes.map((change) => (
                <Typography key={change.channelId} variant="body2">
                  {formatChange(change)}
                </Typography>
              ))}
            </Stack>
          )}
          {analysis && preceding != null && (
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              <Button size="small" variant="outlined" onClick={() => onJumpToSample(preceding)}>
                Previous sample
              </Button>
              <Button size="small" variant="outlined" disabled={bookmarking} onClick={() => void bookmark()}>
                Bookmark the change
              </Button>
            </Stack>
          )}
        </Stack>
      </Collapse>
    </Box>
  );
}
