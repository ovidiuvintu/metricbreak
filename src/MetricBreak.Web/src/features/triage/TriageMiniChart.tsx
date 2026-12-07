import { useState } from "react";
import CloseIcon from "@mui/icons-material/Close";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import ReactECharts from "echarts-for-react";

import { getSeriesColor } from "../../theme/chartTheme";
import type { TriageFile, TriageRuleResult } from "./triageApi";

export type TriageVerdict = "matched" | "no-match" | "not-evaluated";

export function triageVerdict(file: TriageFile): { verdict: TriageVerdict; reason: string | null } {
  if (file.status === "Failed") {
    return {
      verdict: "not-evaluated",
      reason: file.error?.trim() || "This file could not be read.",
    };
  }

  const results = sortedResults(file);
  if (results.length === 0) {
    if ((file.matchedRuleCount ?? 0) > 0) return { verdict: "matched", reason: null };
    return { verdict: "not-evaluated", reason: "No rules were configured." };
  }

  if (results.some((result) => result.status === "Matched")) {
    return { verdict: "matched", reason: null };
  }

  const unevaluated = results.filter((result) => result.status !== "Unmatched");
  if (unevaluated.length > 0) {
    return {
      verdict: "not-evaluated",
      reason: unevaluated
        .map((result) => result.detail?.trim() || `${result.summary} could not be evaluated.`)
        .join(" "),
    };
  }

  return { verdict: "no-match", reason: null };
}

function sortedResults(file: TriageFile): TriageRuleResult[] {
  return [...(file.ruleResults ?? [])].sort((left, right) => left.ruleIndex - right.ruleIndex);
}

function outlineColor(verdict: TriageVerdict): string {
  if (verdict === "matched") return "error.main";
  if (verdict === "no-match") return "success.main";
  return "grey.500";
}

function ruleLine(result: TriageRuleResult): { label: string; detail: string } {
  if (result.status === "Matched") {
    const hits = `${result.matchCount.toLocaleString()} ${result.matchCount === 1 ? "hit" : "hits"}`;
    const when = result.firstTimestamp ? formatClock(result.firstTimestamp) : "time unavailable";
    return { label: "Matched", detail: `${result.summary} · ${hits} · ${when}` };
  }
  if (result.status === "Unmatched") {
    return { label: "No match", detail: `${result.summary} · 0 hits` };
  }
  const reason = result.detail?.trim() || "This rule could not be evaluated.";
  return { label: "Not evaluated", detail: `${result.summary} · ${reason}` };
}

function formatClock(iso: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(iso);
  return match ? `${match[1]} ${match[2]}` : iso;
}

export function TriageMiniChart({
  file,
  busy = false,
  onOpen,
  onRemove,
}: {
  file: TriageFile;
  busy?: boolean;
  onOpen: () => void;
  onRemove?: () => void;
}) {
  const theme = useTheme();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const outcome = triageVerdict(file);
  const results = sortedResults(file);
  const matched = results.filter(result => result.status === "Matched").length;
  const unmatched = results.filter(result => result.status === "Unmatched").length;
  const unevaluated = results.length - matched - unmatched;
  const summary = [
    matched > 0 ? `${matched} matched` : null,
    unmatched > 0 ? `${unmatched} no match` : null,
    unevaluated > 0 ? `${unevaluated} not evaluated` : null,
  ].filter(Boolean).join(" · ");
  const series = (file.preview ?? []).filter((item) => item.values.length > 0);
  const option = {
    animation: false,
    grid: { left: 8, right: 8, top: 16, bottom: 8 },
    tooltip: { trigger: "axis" },
    xAxis: { type: "category", show: false, data: series[0]?.values.map((_, index) => index) ?? [] },
    yAxis: { type: "value", show: false, scale: true },
    series: series.map((item, index) => ({
      name: item.name,
      type: "line",
      showSymbol: false,
      connectNulls: false,
      data: item.values,
      lineStyle: { width: 1.5, color: getSeriesColor(theme.palette.mode, index) },
    })),
  };

  return (
    <Box
      sx={{
        position: "relative",
        bgcolor: "background.paper",
        border: 2,
        borderColor: outlineColor(outcome.verdict),
        borderRadius: 1,
      }}
    >
    {onRemove && (
      <IconButton
        size="small"
        aria-label={`Remove ${file.fileName}`}
        disabled={busy}
        onClick={onRemove}
        sx={{ position: "absolute", top: 2, right: 2, zIndex: 1 }}
      >
        <CloseIcon fontSize="small" />
      </IconButton>
    )}
    <Tooltip
      title={<RuleTooltip file={file} />}
      describeChild
      placement="top"
      arrow
      enterDelay={300}
      slotProps={{ tooltip: { sx: { maxWidth: 420 } } }}
    >
    <Box
      component="button"
      type="button"
      aria-label={chartLabel(file.fileName, outcome.verdict)}
      disabled={busy}
      onClick={onOpen}
      sx={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        width: "100%",
        m: 0,
        p: 1,
        pr: onRemove ? 4.5 : 1,
        textAlign: "left",
        color: "text.primary",
        bgcolor: "transparent",
        border: 0,
        borderRadius: 1,
        cursor: busy ? "wait" : "pointer",
        font: "inherit",
      }}
    >
      <Typography variant="subtitle2" noWrap>
        {file.fileName}
      </Typography>
      {series.length > 0 ? (
        <ReactECharts
          option={option}
          style={{ height: 140, width: "100%", pointerEvents: "none" }}
          opts={{ renderer: "canvas" }}
          notMerge
        />
      ) : (
        <Typography variant="caption" color="text.secondary" sx={{ py: 4, textAlign: "center" }}>
          {file.status === "Failed" ? outcome.reason ?? "This file could not be read." : "No numeric trace."}
        </Typography>
      )}
      {results.length === 0 && outcome.reason && file.status !== "Failed" && (
        <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
          {outcome.reason}
        </Typography>
      )}
      {results.length > 0 && (
        <Typography variant="caption" sx={{ mt: 0.5, color: outlineColor(outcome.verdict) }}>
          {summary}
        </Typography>
      )}
    </Box>
    </Tooltip>
    {results.length > 0 && (
      <Button size="small" onClick={() => setDetailsOpen(true)} aria-label={`Rule details for ${file.fileName}`} sx={{ ml: 0.5, mb: 0.5 }}>
        Rule details
      </Button>
    )}
    <Dialog open={detailsOpen} onClose={() => setDetailsOpen(false)} fullWidth maxWidth="sm" aria-labelledby="triage-rule-details-title">
      <DialogTitle id="triage-rule-details-title">{`Rule results: ${file.fileName}`}</DialogTitle>
      <DialogContent><RuleTooltip file={file} /></DialogContent>
      <DialogActions><Button onClick={() => setDetailsOpen(false)}>Close</Button></DialogActions>
    </Dialog>
    </Box>
  );
}

function chartLabel(fileName: string, verdict: TriageVerdict): string {
  if (verdict === "matched") return `${fileName}, matched`;
  if (verdict === "no-match") return `${fileName}, no match`;
  return `${fileName}, not evaluated`;
}

function RuleTooltip({ file }: { file: TriageFile }) {
  const outcome = triageVerdict(file);
  const results = sortedResults(file);
  if (results.length === 0) {
    return <Typography variant="caption">{outcome.reason ?? "Not evaluated"}</Typography>;
  }

  return (
    <Box sx={{ display: "grid", rowGap: 0.25 }}>
      {results.map((result) => {
        const line = ruleLine(result);
        return (
          <Typography key={result.ruleIndex} variant="caption" component="div">
            {`${line.label} · ${line.detail}`}
          </Typography>
        );
      })}
    </Box>
  );
}
