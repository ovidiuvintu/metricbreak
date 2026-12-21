import { getContrastRatio, ThemeProvider } from "@mui/material/styles";
import { render, screen, waitFor } from "@testing-library/react";
import { init, type EChartsOption } from "echarts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../../shared/api/httpClient";
import { assignChartSeriesColors } from "../../theme/chartTheme";
import { createMetricBreakTheme } from "../../theme/theme";
import { InvestigationChartView } from "./InvestigationChartView";

vi.mock("../../shared/api/httpClient", () => ({ apiRequest: vi.fn() }));
vi.mock("echarts-for-react", () => ({ default: ({ option, notMerge }: { option: unknown; notMerge?: boolean }) => <pre data-testid="chart" data-not-merge={notMerge}>{JSON.stringify(option)}</pre> }));

const data = { totalSamples: 3, channels: [
  { channelId: "p", name: "Pressure", unit: "bar", valueType: "Numeric", values: [1, null, 3] },
  { channelId: "p2", name: "Pressure", unit: "psi", valueType: "Numeric", values: [10, 20, 30] },
  { channelId: "r", name: "Rate", unit: null, valueType: "Numeric", values: [2, 4, 6] },
] };

beforeEach(() => vi.resetAllMocks());

describe("investigation chart view", () => {
  it("renders the selected series with full sample values and preserves gaps", async () => {
    vi.mocked(apiRequest).mockResolvedValue(data);
    const { rerender } = render(<InvestigationChartView selection={{ url: "/overview?projectId=p", channelId: "p", channelName: "Pressure" }} />);
    expect(await screen.findByRole("heading", { name: "Pressure" })).toBeVisible();
    const single = JSON.parse(screen.getByTestId("chart").textContent ?? "{}");
    expect(single.series).toHaveLength(1);
    expect(single.legend).toMatchObject({ top: 8, left: single.grid.left, right: single.grid.right });
    expect(single.grid.top - single.legend.top).toBeGreaterThanOrEqual(32);
    expect(single.series[0].data).toEqual([[0, 1], [1, null], [2, 3]]);
    expect(single.xAxis).toMatchObject({ show: true, name: "Sequence", axisLine: { show: true }, axisTick: { show: true }, axisLabel: { show: true } });
    const slider = single.dataZoom.find((zoom: { type: string }) => zoom.type === "slider");
    expect(slider).toMatchObject({ bottom: 10, height: 24, moveHandleIcon: "none" });
    expect(single.grid.bottom - single.xAxis.nameGap).toBeGreaterThan(slider.bottom + slider.height + 16);
    rerender(<InvestigationChartView selection={{ url: "/overview?projectId=p", channelId: null, channelName: null }} />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "All selected channels" })).toBeVisible());
    const combined = JSON.parse(screen.getByTestId("chart").textContent ?? "{}");
    expect(combined.series.map((series: { name: string }) => series.name)).toEqual(["Pressure", "Pressure", "Rate"]);
    expect(combined.yAxis).toHaveLength(3);
    expect(combined.series.map((series: { yAxisIndex: number }) => series.yAxisIndex)).toEqual([0, 1, 2]);
    expect(combined.yAxis.map((axis: { offset?: number }) => axis.offset ?? 0)).toEqual([0, 0, 64]);
    expect(combined.grid.left).toBe(198);
    expect(combined.grid.right).toBe(94);
    expect(apiRequest).toHaveBeenCalledWith("/overview?projectId=p&includeSamples=true", expect.anything());
  });

  it("resolves a saved chart after its recording is reimported with new channel IDs", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ ...data, discontinuities: [{ previousSequence: 0, nextSequence: 1 }] });
    const url = "/api/investigations/saved/channel-overview?projectId=project";
    const { rerender } = render(<InvestigationChartView selection={{
      url, channelId: "old-pressure-id", channelName: "Pressure",
      savedChannel: { name: "Pressure", unit: "psi", valueType: "Numeric" },
    }} />);
    const option = JSON.parse((await screen.findByTestId("chart")).textContent ?? "{}");
    expect(option.series).toMatchObject([{
      id: "p2", name: "Pressure", data: [[0, 10], [1, null], [1, 20], [2, 30]], connectNulls: false,
    }]);
    expect(screen.queryByText("The selected channel is no longer available.")).not.toBeInTheDocument();
    rerender(<InvestigationChartView selection={{
      url, channelId: "old-rate-id", channelName: "Rate",
      savedChannel: { name: "Rate", unit: null, valueType: "Numeric" },
    }} />);
    expect(JSON.parse(screen.getByTestId("chart").textContent ?? "{}").series).toMatchObject([
      { id: "r", name: "Rate", data: [[0, 2], [1, null], [1, 4], [2, 6]] },
    ]);
    expect(apiRequest).toHaveBeenCalledTimes(1);
  });

  it("uses a valid samples query for an investigation without a project", async () => {
    vi.mocked(apiRequest).mockResolvedValue(data);
    render(<InvestigationChartView selection={{
      url: "/api/investigations/saved/channel-overview", channelId: "old-rate-id", channelName: "Rate",
      savedChannel: { name: "Rate", unit: null, valueType: "Numeric" },
    }} />);
    await screen.findByTestId("chart");
    expect(apiRequest).toHaveBeenCalledWith("/api/investigations/saved/channel-overview?includeSamples=true", expect.anything());
  });

  it.each([
    { name: "Pressure", unit: "kPa", valueType: "Numeric" },
    { name: "Pressure", unit: "bar", valueType: "Categorical" },
    { name: "Missing pressure", unit: "bar", valueType: "Numeric" },
  ])("does not substitute a different channel for a missing saved descriptor ($name, $unit, $valueType)", async (savedChannel) => {
    vi.mocked(apiRequest).mockResolvedValue(data);
    render(<InvestigationChartView selection={{
      url: "/overview?projectId=p", channelId: "p", channelName: savedChannel.name, savedChannel,
    }} />);
    expect(await screen.findByText("The selected channel is no longer available.")).toBeVisible();
    expect(screen.queryByTestId("chart")).not.toBeInTheDocument();
  });

  it("does not guess when a saved channel descriptor matches multiple channels", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ ...data, channels: [
      ...data.channels, { ...data.channels[0], channelId: "duplicate-pressure", values: [7, 8, 9] },
    ] });
    render(<InvestigationChartView selection={{
      url: "/overview?projectId=p", channelId: "old-pressure-id", channelName: "Pressure",
      savedChannel: { name: "Pressure", unit: "bar", valueType: "Numeric" },
    }} />);
    expect(await screen.findByText("The selected channel is no longer available.")).toBeVisible();
    expect(screen.queryByTestId("chart")).not.toBeInTheDocument();
  });

  it("does not remap a missing live-session channel by name", async () => {
    vi.mocked(apiRequest).mockResolvedValue(data);
    render(<InvestigationChartView selection={{
      url: "/api/sessions/session/channel-overview?channelIds=old-id", channelId: "old-id", channelName: "Pressure",
    }} />);
    expect(await screen.findByText("The selected channel is no longer available.")).toBeVisible();
    expect(screen.queryByTestId("chart")).not.toBeInTheDocument();
  });

  it("never plots the previous recording while another saved chart is loading", async () => {
    vi.mocked(apiRequest).mockResolvedValueOnce(data).mockImplementationOnce(() => new Promise(() => {}));
    const selection = {
      channelId: "old-pressure-id", channelName: "Pressure",
      savedChannel: { name: "Pressure", unit: "bar", valueType: "Numeric" },
    };
    const { rerender } = render(<InvestigationChartView selection={{ ...selection, url: "/api/investigations/first/channel-overview" }} />);
    await screen.findByTestId("chart");
    rerender(<InvestigationChartView selection={{ ...selection, url: "/api/investigations/second/channel-overview" }} />);
    expect(screen.queryByTestId("chart")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Loading chart")).toBeVisible();
  });

  it("breaks every series at an authoritative discontinuity without dropping samples", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ ...data, discontinuities: [{ previousSequence: 0, nextSequence: 1 }] });
    render(<InvestigationChartView selection={{ url: "/overview?projectId=p", channelId: null, channelName: null }} />);
    const option = JSON.parse((await screen.findByTestId("chart")).textContent ?? "{}");
    expect(option.series[1].data).toEqual([[0, 10], [1, null], [1, 20], [2, 30]]);
    expect(option.series[0].data).toEqual([[0, 1], [1, null], [1, null], [2, 3]]);
  });

  it.each(["light", "dark"] as const)("uses readable Y-axis and legend labels in %s mode", async (mode) => {
    vi.mocked(apiRequest).mockResolvedValue(data);
    const theme = createMetricBreakTheme(mode);
    render(<ThemeProvider theme={theme}><InvestigationChartView selection={{ url: "/overview?projectId=p", channelId: "p", channelName: "Pressure" }} /></ThemeProvider>);

    const option = JSON.parse((await screen.findByTestId("chart")).textContent ?? "{}");
    expect(option.yAxis).toMatchObject({ type: "value", scale: true, axisLabel: { color: theme.palette.text.primary } });
    expect(getContrastRatio(option.yAxis.axisLabel.color, theme.palette.background.default)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(option.legend.textStyle.color, theme.palette.background.default)).toBeGreaterThanOrEqual(4.5);
    expect(option.legend.pageTextStyle.color).toBe(option.legend.textStyle.color);
  });

  it("replaces rendered series when switching from all channels to individual channels", async () => {
    const channelColorRoster = [{ channelId: "excluded", name: "Treating pressure" }, ...data.channels];
    vi.mocked(apiRequest).mockResolvedValue({ ...data, channelColorRoster });
    const expectedColors = assignChartSeriesColors("light", channelColorRoster);
    const url = "/overview?projectId=p";
    const { rerender } = render(<InvestigationChartView selection={{ url, channelId: null, channelName: null }} />);
    await screen.findByTestId("chart");
    const canvasContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const chart = init(null, null, { renderer: "svg", ssr: true, width: 800, height: 420 });
    const updateChart = () => {
      const element = screen.getByTestId("chart");
      const option: EChartsOption = JSON.parse(element.textContent ?? "{}");
      chart.setOption(option, { notMerge: element.getAttribute("data-not-merge") === "true" });
    };
    try {
      updateChart();
      expect(chart.getOption().series).toHaveLength(3);
      for (const channel of [data.channels[0], data.channels[2], data.channels[1]]) {
        rerender(<InvestigationChartView selection={{ url, channelId: channel.channelId, channelName: channel.name }} />);
        updateChart();
        expect(chart.getOption().series).toMatchObject([{
          name: channel.name,
          itemStyle: { color: expectedColors.get(channel.channelId) },
          lineStyle: { color: expectedColors.get(channel.channelId) },
          data: channel.values.map((value, sample) => [sample, value]),
        }]);
        expect(chart.getOption().series).toHaveLength(1);
      }
      rerender(<InvestigationChartView selection={{ url, channelId: null, channelName: null }} />);
      updateChart();
      expect(chart.getOption().series).toHaveLength(3);
      expect(apiRequest).toHaveBeenCalledTimes(1);
    } finally {
      chart.dispose();
      canvasContext.mockRestore();
    }
  });
});
