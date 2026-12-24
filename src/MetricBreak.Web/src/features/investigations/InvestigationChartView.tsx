import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useEffect, useState } from "react";
import { Alert, Box, CircularProgress, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import ReactECharts from "echarts-for-react";
import { apiRequest } from "../../shared/api/httpClient";
import { assignChartSeriesColors } from "../../theme/chartTheme";
import { resolveChartChannel, type ChartSelection, type Overview } from "./investigationChartSelection";

export function InvestigationChartView({ selection }: { selection: ChartSelection }) {
  // Never reuse another recording's sample data, even if its channel names match.
  return <ChartForRecording key={selection.url} selection={selection} />;
}

function ChartForRecording({ selection }: { selection: ChartSelection }) {
  const domainText = useDomainText();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const theme = useTheme();
  const { url, channelId, channelName } = selection;
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setData(null);
    setError(null);
    void apiRequest<Overview>(`${url}${url.includes("?") ? "&" : "?"}includeSamples=true`, { signal: controller.signal }).then((result) => {
      if (current) setData(result);
    }).catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : "Unable to load chart data.");
    });
    return () => { current = false; controller.abort(); };
  }, [url]);

  const title = channelName ?? "All selected channels";
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return <CircularProgress aria-label="Loading chart" />;
  const matched = resolveChartChannel(data.channels, selection);
  const selected = channelId === null ? data.channels : matched ? [matched] : [];
  if (!selected.length) return <Alert severity="error">The selected channel is no longer available.</Alert>;
  const colors = assignChartSeriesColors(theme.palette.mode, data.channelColorRoster ?? data.channels);
  const numeric = selected.filter((channel) => channel.valueType === "Numeric");
  const boundaries = new Set((data.discontinuities ?? []).map((gap) => gap.nextSequence));
  const unitGroups = [...new Set(numeric.map((channel) => channel.unit?.trim() || channel.name))];
  const multiAxis = channelId === null && unitGroups.length > 1;
  const axisGutter = 64;
  const axisFor = (channel: (typeof numeric)[number]) => unitGroups.indexOf(channel.unit?.trim() || channel.name);
  const yAxis = multiAxis
    ? unitGroups.map((unit, index) => ({
      type: "value" as const,
      name: unit,
      nameLocation: "middle" as const,
       nameGap: 36,
      position: index % 2 === 0 ? "left" as const : "right" as const,
       offset: Math.floor(index / 2) * axisGutter,
      scale: true,
      axisLabel: { color: colors.get(numeric.find((channel) => (channel.unit?.trim() || channel.name) === unit)?.channelId ?? "") },
      axisLine: { show: true, lineStyle: { color: colors.get(numeric.find((channel) => (channel.unit?.trim() || channel.name) === unit)?.channelId ?? "") } },
    }))
    : { type: "value" as const, scale: true, axisLabel: { color: theme.palette.text.primary } };
  return <Box sx={{ p: 2, minWidth: 0 }}>
    <Typography variant="h6">{title}</Typography>
    <Typography variant="body2" color="text.secondary">{domainText("Full recording · ")}{data.totalSamples.toLocaleString()} samples</Typography>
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
       grid: { left: multiAxis ? 70 + Math.ceil(unitGroups.length / 2) * axisGutter : 70, right: multiAxis ? 30 + Math.floor(unitGroups.length / 2) * axisGutter : 30, top: 50, bottom: 100 },
      xAxis: {
        type: "value", show: true, name: "Sequence", nameLocation: "middle", nameGap: 32,
        min: 0, max: Math.max(0, data.totalSamples - 1),
        axisLine: { show: true, lineStyle: { color: theme.palette.text.secondary } },
        axisTick: { show: true, lineStyle: { color: theme.palette.text.secondary } },
        axisLabel: { show: true, color: theme.palette.text.secondary },
        nameTextStyle: { color: theme.palette.text.secondary },
      },
       yAxis,
      dataZoom: [{ type: "inside" }, { type: "slider", bottom: 10, height: 24, moveHandleIcon: "none" }],
      series: numeric.map((channel) => ({
        id: channel.channelId,
        name: channel.name, type: "line", showSymbol: false, connectNulls: false,
        itemStyle: { color: colors.get(channel.channelId) },
        lineStyle: { color: colors.get(channel.channelId) },
         yAxisIndex: multiAxis ? axisFor(channel) : 0,
        data: (channel.values ?? []).flatMap((value, sample) =>
          boundaries.has(sample) && sample > 0 ? [[sample, null], [sample, value]] : [[sample, value]]),
      })),
    }} /> : <Typography color="text.secondary">No numeric channels to plot.</Typography>}
  </Box>;
}
