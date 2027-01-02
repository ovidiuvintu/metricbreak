import { useMemo, useState } from "react";
import { Box, Button, Slider, Tooltip, Typography } from "@mui/material";
import type { TimelineScanState } from "./AnomalyScanPanel";
import type { AnomalySuggestion } from "./anomalyScanTypes";

import { buildTreatmentMarkers } from "./treatmentTimelineMarkers";

export function TreatmentOverviewTimeline({ sampleCount, sequence, busy, scan, onSeek, onFinding, onViewAnomalies }: {
  sampleCount: number;
  sequence: number;
  busy: boolean;
  scan: TimelineScanState | null;
  onSeek: (sequence: number) => void;
  onFinding: (finding: AnomalySuggestion) => void;
  onViewAnomalies: () => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const result = scan?.result;
  const markers = useMemo(() => buildTreatmentMarkers(result?.suggestions ?? [], sampleCount), [result, sampleCount]);
  const candidateCount = result?.suggestions.length ?? 0;
  const label = scan?.loading ? "Scanning for anomalies…"
    : scan?.error ? "Anomaly scan needs review"
    : scan?.cancelled ? "Anomaly scan cancelled"
    : result ? `${candidateCount.toLocaleString()} candidate${candidateCount === 1 ? "" : "s"} shown${result.truncated ? " · limited results" : ""}`
    : "Anomalies not scanned";
  return (
    <Box role="region" aria-label="Treatment overview timeline" sx={{ px: 0.5 }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1 }}>
        <Typography variant="caption" color="text.secondary">Full treatment</Typography>
        <Button size="small" color={scan?.error ? "warning" : "inherit"} onClick={onViewAnomalies} sx={{ textTransform: "none", py: 0 }}>
          {label}
        </Button>
      </Box>
      <Box sx={{ mx: 1, position: "relative" }}>
        <Box sx={{ height: 9, position: "relative" }} aria-label="Anomaly candidate markers">
          {markers.map(({ bucket, finding, count, percent }) => {
            const name = `${finding.channelName ?? "Recording"} · ${finding.type} · sample ${finding.triggerSequence.toLocaleString()}${count > 1 ? ` · ${count} nearby candidates` : ""}`;
            return <Tooltip key={bucket} title={name} placement="top"><Box component="button" type="button"
              aria-label={name} disabled={busy} onClick={() => onFinding(finding)}
              sx={{ position: "absolute", left: `${percent}%`, top: 0, transform: "translateX(-50%)",
                width: 9, height: 9, borderRadius: 0.5, border: 0, p: 0, bgcolor: "warning.main", cursor: "pointer",
                "&:focus-visible": { outline: "2px solid", outlineColor: "text.primary" } }} /></Tooltip>;
          })}
        </Box>
        <Slider size="small" aria-label="Treatment position" min={0} max={Math.max(1, sampleCount - 1)}
          disabled={busy || sampleCount <= 1} value={draft ?? Math.max(0, Math.min(sequence, sampleCount - 1))}
          onChange={(_, value) => { if (typeof value === "number") setDraft(value); }}
          onChangeCommitted={(_, value) => { setDraft(null); if (typeof value === "number") onSeek(value); }}
          onBlur={() => setDraft(null)} onPointerCancel={() => setDraft(null)}
          valueLabelDisplay="auto" sx={{ py: "6px", display: "block" }} />
      </Box>
    </Box>
  );
}
