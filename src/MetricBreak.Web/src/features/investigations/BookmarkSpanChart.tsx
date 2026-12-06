import { useEffect, useState } from "react";
import { Box, CircularProgress, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import ReactECharts from "echarts-for-react";

import { getSeriesColor } from "../../theme/chartTheme";
import { recordingApi } from "../recordings/recordingApi";
import { recordingCatalogApi, type RecordingSampleChannel } from "../recordings/recordingCatalogApi";
import type { SampleRangeItem } from "../recordings/sampleTypes";
import { numericPlotValue } from "../recordings/chartAxisAssignment";
import { bookmarkSampleWindow } from "./bookmarkChartState";

export { BOOKMARK_SPAN_AFTER, BOOKMARK_SPAN_BEFORE, bookmarkSampleWindow } from "./bookmarkChartState";

export interface BookmarkChartChannel {
  channelId: string;
  name: string;
  yAxisIndex: 0 | 1;
}

export function clampBookmarkWindow(
  windowStart: number,
  windowCount: number,
  sampleCount: number,
): { start: number; count: number } | null {
  if (!Number.isSafeInteger(windowStart) || !Number.isSafeInteger(windowCount)) return null;
  if (windowStart < 0 || windowCount < 1 || sampleCount < 1 || windowStart >= sampleCount) return null;
  const count = Math.min(windowCount, sampleCount - windowStart);
  if (count < 1) return null;
  return { start: windowStart, count };
}

export function resolveBookmarkChannels(
  available: RecordingSampleChannel[],
  channelNames: string[],
  rightAxisNames: string[],
): BookmarkChartChannel[] {
  const wanted = channelNames.length > 0
    ? channelNames
    : available.slice(0, 3).map((channel) => channel.name);
  const right = new Set(rightAxisNames.map((name) => name.toLowerCase()));
  return wanted.flatMap((name) => {
    const match = available.find((channel) => channel.name.toLowerCase() === name.toLowerCase());
    if (!match) return [];
    const yAxisIndex: 0 | 1 = right.has(match.name.toLowerCase()) ? 1 : 0;
    return [{ channelId: match.channelId, name: match.name, yAxisIndex }];
  });
}

export function BookmarkSpanChart({
  sessionId = null,
  recordingId = null,
  sampleSequence,
  sampleCount,
  channels = [],
  channelNames = [],
  rightAxisNames = [],
  windowStart = null,
  windowCount = null,
}: {
  sessionId?: string | null;
  recordingId?: string | null;
  sampleSequence: number;
  sampleCount: number;
  channels?: BookmarkChartChannel[];
  channelNames?: string[];
  rightAxisNames?: string[];
  windowStart?: number | null;
  windowCount?: number | null;
}) {
  const theme = useTheme();
  const span = (windowStart != null && windowCount != null)
    ? clampBookmarkWindow(windowStart, windowCount, sampleCount)
    : bookmarkSampleWindow(sampleSequence, sampleCount);
  const channelKey = channels.map((channel) => `${channel.channelId}:${channel.yAxisIndex}`).join("|");
  const nameKey = `${channelNames.join("|")}::${rightAxisNames.join("|")}`;
  const [loaded, setLoaded] = useState<{
    samples: SampleRangeItem[];
    channels: BookmarkChartChannel[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const useSession = Boolean(sessionId && channels.length > 0);

  useEffect(() => {
    if (!span || (!useSession && !recordingId)) {
      setLoaded(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoaded(null);
    setError(null);
    const request = useSession
      ? recordingApi.getSamples(sessionId!, span.start, span.count).then((response) => ({
          samples: response.samples,
          channels,
        }))
      : recordingCatalogApi.getSamples(recordingId!, span.start, span.count).then((response) => ({
          samples: response.samples,
          channels: resolveBookmarkChannels(response.channels, channelNames, rightAxisNames),
        }));
    void request
      .then((result) => {
        if (!cancelled) setLoaded(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load this span.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [useSession, sessionId, recordingId, span?.start, span?.count, channelKey, nameKey]);

  if (!span || (!useSession && !recordingId)) {
    return (
      <Typography variant="caption" color="text.secondary">
        Turn on a channel to see this span.
      </Typography>
    );
  }

  if (error) {
    return (
      <Typography variant="caption" color="error">
        {error}
      </Typography>
    );
  }

  const samples = loaded?.samples ?? null;
  const plottedChannels = loaded?.channels ?? [];

  if (!samples) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 1.5 }}>
        <CircularProgress size={16} />
      </Box>
    );
  }

  const plotted = plottedChannels.filter((channel) =>
    samples.some((sample) => numericPlotValue(sample, channel.channelId) !== null));
  if (plotted.length === 0) {
    return (
      <Typography variant="caption" color="text.secondary">
        No numeric values in this span.
      </Typography>
    );
  }

  const dark = theme.palette.mode === "dark";
  const hasRight = plotted.some((channel) => channel.yAxisIndex === 1);
  const option = {
    animation: false,
    grid: { left: 8, right: 8, top: 22, bottom: 4 },
    tooltip: { show: false },
    legend: {
      show: true,
      top: 0,
      left: 0,
      itemWidth: 10,
      itemHeight: 6,
      textStyle: { fontSize: 10, color: theme.palette.text.secondary },
    },
    xAxis: {
      type: "value",
      min: span.start,
      max: span.start + span.count - 1,
      axisLabel: { show: false },
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { show: false },
    },
    yAxis: [0, 1].map((index) => ({
      type: "value",
      scale: true,
      show: false,
      position: index === 1 ? "right" : "left",
    })),
    series: plotted.map((channel, index) => ({
      name: channel.name,
      type: "line",
      yAxisIndex: hasRight ? channel.yAxisIndex : 0,
      showSymbol: false,
      connectNulls: false,
      data: samples.map((sample) => [sample.sequence, numericPlotValue(sample, channel.channelId)]),
      lineStyle: { width: 1.5, color: getSeriesColor(theme.palette.mode, index) },
      itemStyle: { color: getSeriesColor(theme.palette.mode, index) },
      markLine: index === 0
        ? {
            silent: true,
            symbol: "none",
            animation: false,
            label: {
              show: true,
              formatter: sampleSequence.toLocaleString(),
              color: dark ? "#f8fafc" : theme.palette.text.primary,
              fontSize: 10,
              fontWeight: 600,
            },
            lineStyle: { color: "#f59e0b", width: 1.5, type: "solid" },
            data: [{ xAxis: sampleSequence }],
          }
        : undefined,
    })),
  };

  return (
    <Box
      aria-label={`Span around sample ${sampleSequence.toLocaleString()}`}
      sx={{
        mt: 0.75,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        overflow: "hidden",
        bgcolor: "background.paper",
      }}
    >
      <ReactECharts
        option={option}
        style={{ height: 128, width: "100%", pointerEvents: "none" }}
        opts={{ renderer: "canvas" }}
        notMerge
      />
    </Box>
  );
}
