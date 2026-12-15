import { useEffect, useState } from "react";
import { Alert, Box, CircularProgress, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import ReactECharts from "echarts-for-react";
import { apiRequest } from "../../shared/api/httpClient";
import { assignChartSeriesColors } from "../../theme/chartTheme";
import type { ChartSelection, Overview } from "./InvestigationChannelCharts";

export function InvestigationChartView({ selection }: { selection: ChartSelection }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const theme = useTheme();
  const { url, channelId, channelName } = selection;
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setData(null);
    setError(null);
    void apiRequest<Overview>(`${url}&includeSamples=true`, { signal: controller.signal }).then((result) => {
      if (current) setData(result);
    }).catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : "Unable to load chart data.");
    });
    return () => { current = false; controller.abort(); };
  }, [url]);

  const title = channelName ?? "All selected channels";
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return <CircularProgress aria-label="Loading chart" />;
  const selected = channelId === null ? data.channels : data.channels.filter((channel) => channel.channelId === channelId);
  const colors = assignChartSeriesColors(theme.palette.mode, data.channelColorRoster ?? data.channels);
  const numeric = selected.filter((channel) => channel.valueType === "Numeric");
  const boundaries = new Set((data.discontinuities ?? []).map((gap) => gap.nextSequence));
  if (!selected.length) return <Alert severity="error">The selected channel is no longer available.</Alert>;
  return <Box sx={{ p: 2, minWidth: 0 }}>
    <Typography variant="h6">{title}</Typography>
    <Typography variant="body2" color="text.secondary">Full recording · {data.totalSamples.toLocaleString()} samples</Typography>
    {selected.some((channel) => channel.valueType !== "Numeric") && <Alert severity="info">Non-numeric channels cannot be plotted on this chart.</Alert>}
    {numeric.length > 0 ? <ReactECharts notMerge style={{ height: 420, width: "100%" }} option={{
      animation: false,
      tooltip: { trigger: "axis" },
      legend: {
        type: "scroll",
        data: numeric.map((channel) => channel.name),
        top: 8,
        left: 70,
        right: 30,
        textStyle: { color: theme.palette.text.primary },
        pageTextStyle: { color: theme.palette.text.primary },
        pageIconColor: theme.palette.text.secondary,
      },
      grid: { left: 70, right: 30, top: 50, bottom: 100 },
      xAxis: {
        type: "value", show: true, name: "Sequence", nameLocation: "middle", nameGap: 32,
        min: 0, max: Math.max(0, data.totalSamples - 1),
        axisLine: { show: true, lineStyle: { color: theme.palette.text.secondary } },
        axisTick: { show: true, lineStyle: { color: theme.palette.text.secondary } },
        axisLabel: { show: true, color: theme.palette.text.secondary },
        nameTextStyle: { color: theme.palette.text.secondary },
      },
      yAxis: { type: "value", scale: true, axisLabel: { color: theme.palette.text.primary } },
      dataZoom: [{ type: "inside" }, { type: "slider", bottom: 10, height: 24, moveHandleIcon: "none" }],
      series: numeric.map((channel) => ({
        id: channel.channelId,
        name: channel.name, type: "line", showSymbol: false, connectNulls: false,
        itemStyle: { color: colors.get(channel.channelId) },
        lineStyle: { color: colors.get(channel.channelId) },
        data: (channel.values ?? []).flatMap((value, sample) =>
          boundaries.has(sample) && sample > 0 ? [[sample, null], [sample, value]] : [[sample, value]]),
      })),
    }} /> : <Typography color="text.secondary">No numeric channels to plot.</Typography>}
  </Box>;
}
