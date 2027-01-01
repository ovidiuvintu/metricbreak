import { useState } from "react";
import CloseIcon from "@mui/icons-material/Close";
import { Box, Button, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip, Typography } from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import { useTheme } from "@mui/material/styles";
import ReactECharts from "echarts-for-react";

import { assignChartSeriesColors, getSeriesStyle } from "../../theme/chartTheme";
import { useTooltipsEnabled } from "../../theme/tooltipPreferenceContext";
import type { TriageFile, TriageRuleResult } from "./triageApi";
import { ruleDisplayLabel, sortedResults, triageVerdict, type TriageVerdict } from "./triageVerdict";

function outlineColor(verdict: TriageVerdict): string {
  if (verdict === "matched") return "error.main";
  if (verdict === "no-match") return "success.main";
  return "grey.500";
}

function ruleLine(result: TriageRuleResult): { label: string; detail: string } {
  if (result.status === "Matched") {
    const hits = `${result.matchCount.toLocaleString()} ${result.matchCount === 1 ? "hit" : "hits"}`;
    const when = result.firstTimestamp ? formatClock(result.firstTimestamp) : "time unavailable";
    return { label: "Matched", detail: `${ruleDisplayLabel(result)} · ${hits} · ${when}` };
  }
  if (result.status === "Unmatched") {
    return { label: "No match", detail: `${ruleDisplayLabel(result)} · 0 hits` };
  }
  const reason = result.detail?.trim() || "This rule could not be evaluated.";
  return { label: "Not evaluated", detail: `${ruleDisplayLabel(result)} · ${reason}` };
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
  const tooltipsEnabled = useTooltipsEnabled();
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
  const channelIdsByName = new Map<string, string[]>();
  const channels = file.channels.map((channel, index) => {
    const channelId = String(index);
    if (channel.valueType === "Numeric") {
      const matchingIds = channelIdsByName.get(channel.name) ?? [];
      matchingIds.push(channelId);
      channelIdsByName.set(channel.name, matchingIds);
    }
    return { channelId, name: channel.name };
  });
  const seriesColors = assignChartSeriesColors(theme.palette.mode, channels);
  const series = (file.preview ?? []).map((item, index) => {
    const channelId = channelIdsByName.get(item.name)?.shift();
    const color = (channelId && seriesColors.get(channelId)) ||
      getSeriesStyle(theme.palette.mode, item.name, index).color;
    return { ...item, color, key: channelId ?? `preview-${index}` };
  }).filter((item) => item.values.length > 0);
  const option = {
    animation: false,
    grid: { left: 8, right: 8, top: 16, bottom: 8 },
    tooltip: { show: tooltipsEnabled, trigger: "axis" },
    xAxis: { type: "value", show: false, splitLine: { show: false } },
    yAxis: { type: "value", show: false, scale: true, splitLine: { show: false } },
    series: series.map((item) => ({
      name: item.name,
      type: "line",
      showSymbol: false,
      connectNulls: false,
      data: item.points ? item.points.flatMap((point, index) =>
        point.breakBefore && index > 0
          ? [[point.sequence - 0.5, null], [point.sequence, point.value]]
          : [[point.sequence, point.value]]) : item.values.map((value, sequence) => [sequence, value]),
      itemStyle: { color: item.color },
      lineStyle: { width: 1.5, color: item.color },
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
      {series.length > 0 && (
        <Box component="span" sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          {series.map(({ key, name, color }) => (
            <Typography key={key} component="span" variant="caption" color="text.primary"
              sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, overflowWrap: "anywhere" }}>
              <Box component="span" aria-hidden="true"
                sx={{ width: 10, height: 2, flexShrink: 0, bgcolor: color }} />
              {name}
            </Typography>
          ))}
        </Box>
      )}
      {results.length === 0 && outcome.reason && file.status !== "Failed" && (
        <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
          {outcome.reason}
        </Typography>
      )}
      {file.status === "Scanned" && (
        <Typography variant="caption" color="primary.main" sx={{ mt: 0.5, fontWeight: 600 }}>
          {file.firstRuleSampleSequence === null ? "Open from start" : "Open at first match"}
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
    <ModalDialog open={detailsOpen} onClose={() => setDetailsOpen(false)} fullWidth maxWidth="sm" aria-labelledby="triage-rule-details-title">
      <DialogTitle id="triage-rule-details-title">{`Rule results: ${file.fileName}`}</DialogTitle>
      <DialogContent><RuleTooltip file={file} /></DialogContent>
      <DialogActions><Button onClick={() => setDetailsOpen(false)}>Close</Button></DialogActions>
    </ModalDialog>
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
