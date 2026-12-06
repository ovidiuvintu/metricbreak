import { Box, Tooltip, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import ReactECharts from "echarts-for-react";

import { getSeriesColor } from "../../theme/chartTheme";
import type { TriageFile } from "./triageApi";

export function fileHasIssues(file: TriageFile): boolean {
  if (file.status === "Failed" || file.isStale === true) return true;
  if ((file.matchedRuleCount ?? 0) > 0) return true;
  if (file.importIssues.length > 0) return true;
  if ((file.missingData?.missingValueCount ?? 0) > 0) return true;
  const quality = file.timestampQuality;
  if (!quality) return false;
  return quality.gapCount > 0
    || quality.duplicateGroupCount > 0
    || (quality.missingTimestampCount ?? 0) > 0;
}

export function TriageMiniChart({
  file,
  busy = false,
  onOpen,
}: {
  file: TriageFile;
  busy?: boolean;
  onOpen: () => void;
}) {
  const theme = useTheme();
  const issues = fileHasIssues(file);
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
    <Tooltip
      title={<RuleTooltip file={file} />}
      placement="top"
      arrow
      enterDelay={300}
      slotProps={{ tooltip: { sx: { maxWidth: 420 } } }}
    >
    <Box
      component="button"
      type="button"
      aria-label={issues ? `${file.fileName}, issues found` : file.fileName}
      disabled={busy}
      onClick={onOpen}
      sx={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        width: "100%",
        m: 0,
        p: 1,
        textAlign: "left",
        color: "text.primary",
        bgcolor: "background.paper",
        border: 2,
        borderColor: issues ? "error.main" : "success.main",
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
          {file.status === "Failed" ? file.error ?? "This file could not be read." : "No numeric trace."}
        </Typography>
      )}
    </Box>
    </Tooltip>
  );
}

function RuleTooltip({ file }: { file: TriageFile }) {
  const results = [...(file.ruleResults ?? [])].sort((left, right) => left.ruleIndex - right.ruleIndex);
  if (results.length === 0) {
    return <Typography variant="caption">No rules</Typography>;
  }

  return (
    <Box sx={{ display: "grid", rowGap: 0.25 }}>
      {results.map((result) => (
        <Typography key={result.ruleIndex} variant="caption" component="div">
          {`${result.summary} — Violated: ${result.status === "Matched" ? "Yes" : "No"}`}
        </Typography>
      ))}
    </Box>
  );
}
