import { ThemeProvider, createTheme } from "@mui/material/styles";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { assignChartSeriesColors } from "../../theme/chartTheme";
import { TriageMiniChart } from "./TriageMiniChart";
import type { TriageFile } from "./triageApi";

vi.mock("echarts-for-react", () => ({ default: ({ option }: { option: unknown }) => <pre data-testid="chart">{JSON.stringify(option)}</pre> }));

function createFile(): TriageFile {
  return {
    fileName: "pump.csv",
    filePath: "pump.csv",
    sizeInBytes: 20,
    lastWriteTimeUtc: null,
    status: "Scanned",
    error: null,
    sampleCount: 2,
    startTimestampNanoseconds: 0,
    endTimestampNanoseconds: 1,
    timestampStart: null,
    timestampEnd: null,
    timestampOrigin: null,
    channels: [],
    timestampQuality: null,
    missingData: null,
    importIssues: [],
    matchedRuleCount: 1,
    firstRuleSampleSequence: 0,
    firstRuleTimestamp: null,
    ruleResults: [
      {
        ruleIndex: 1,
        summary: "At least 1 duplicate timestamp group",
        status: "Unmatched",
        matchCount: 0,
        firstSampleSequence: null,
        firstTimestamp: null,
        detail: null,
      },
      {
        ruleIndex: 0,
        summary: "Pressure > 11",
        status: "Matched",
        matchCount: 2,
        firstSampleSequence: 0,
        firstTimestamp: "2026-11-08T10:00:04Z",
        detail: null,
      },
    ],
  };
}

describe("TriageMiniChart tooltip", () => {
  it("uses the replay palette for the original columns and shows matching swatches", () => {
    const file = createFile();
    file.channels = [
      { name: "Pump state", unit: null, valueType: "Categorical", missingCount: 0 },
      { name: "Treating pressure", unit: "psi", valueType: "Numeric", missingCount: 0 },
      { name: "Slurry rate", unit: "bpm", valueType: "Numeric", missingCount: 0 },
      { name: "Slurry rate", unit: "bpm", valueType: "Numeric", missingCount: 0 },
    ];
    file.preview = [
      { name: "Treating pressure", values: [] },
      { name: "Slurry rate", values: [4, 6] },
      { name: "Slurry rate", values: [5, 7] },
    ];
    const expected = assignChartSeriesColors("light", file.channels.map((channel, index) => ({
      channelId: String(index),
      name: channel.name,
    })));

    render(<TriageMiniChart file={file} onOpen={vi.fn()} />);
    const option = JSON.parse(screen.getByTestId("chart").textContent ?? "{}");
    expect(option.series.map((item: { lineStyle: { color: string } }) => item.lineStyle.color))
      .toEqual([expected.get("2"), expected.get("3")]);
    const labels = screen.getAllByText("Slurry rate");
    expect(labels).toHaveLength(2);
    expect(labels[0].querySelector("[aria-hidden]")).toHaveStyle({ backgroundColor: expected.get("2") });
    expect(labels[1].querySelector("[aria-hidden]")).toHaveStyle({ backgroundColor: expected.get("3") });
  });
  it("renders sequence-aware preview gaps without losing the endpoints", () => {
    const file = createFile();
    file.preview = [
      { name: "Pressure", values: [1, 2, null, 4], points: [
        { sequence: 10, value: 1 }, { sequence: 11, value: 2, breakBefore: true },
        { sequence: 12, value: null }, { sequence: 13, value: 4, breakBefore: true },
      ] },
      { name: "Rate", values: [5, null, 7, 8], points: [
        { sequence: 10, value: 5 }, { sequence: 11, value: null, breakBefore: true },
        { sequence: 12, value: 7 }, { sequence: 13, value: 8, breakBefore: true },
      ] },
    ];
    render(<TriageMiniChart file={file} onOpen={vi.fn()} />);
    const option = JSON.parse(screen.getByTestId("chart").textContent ?? "{}");
    expect(option.xAxis.type).toBe("value");
    expect(option.series[0].data).toEqual([[10, 1], [10.5, null], [11, 2], [12, null], [12.5, null], [13, 4]]);
    expect(option.series[1].data).toEqual([[10, 5], [10.5, null], [11, null], [12, 7], [12.5, null], [13, 8]]);
    expect(option.series[0].connectNulls).toBe(false);
    expect(file.preview[0].points).toHaveLength(4);
  });

  it("renders legacy values without point metadata", () => {
    const file = createFile();
    file.preview = [{ name: "Pressure", values: [1, null, 3] }];
    render(<TriageMiniChart file={file} onOpen={vi.fn()} />);
    const option = JSON.parse(screen.getByTestId("chart").textContent ?? "{}");
    expect(option.series[0].data).toEqual([[0, 1], [1, null], [2, 3]]);
  });

  it("renders older points without boundary flags", () => {
    const file = createFile();
    file.preview = [{ name: "Pressure", values: [1, null, 2], points: [
      { sequence: 10, value: 1 }, { sequence: 11, value: null }, { sequence: 11, value: 2 },
    ] }];
    render(<TriageMiniChart file={file} onOpen={vi.fn()} />);
    const option = JSON.parse(screen.getByTestId("chart").textContent ?? "{}");
    expect(option.series[0].data).toEqual([[10, 1], [11, null], [11, 2]]);
  });

  it("lists each rule and whether it was violated", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider theme={createTheme()}>
        <TriageMiniChart file={createFile()} onOpen={vi.fn()} />
      </ThemeProvider>,
    );

    await user.hover(screen.getByRole("button", { name: "pump.csv, matched" }));

    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Matched · Pressure > 11 · 2 hits · 2026-11-08 10:00:04");
    expect(tooltip).toHaveTextContent("No match · At least 1 duplicate timestamp group · 0 hits");
    expect(tooltip.textContent?.indexOf("Pressure > 11")).toBeLessThan(
      tooltip.textContent?.indexOf("duplicate timestamp") ?? -1,
    );
    expect(screen.getByRole("button", { name: "pump.csv, matched" })).toHaveTextContent("1 matched · 1 no match");
    await user.click(screen.getByRole("button", { name: "Rule details for pump.csv" }));
    const dialog = screen.getByRole("dialog", { name: "Rule results: pump.csv" });
    expect(dialog).toHaveTextContent("Matched · Pressure > 11 · 2 hits · 2026-11-08 10:00:04");
    expect(dialog).toHaveTextContent("No match · At least 1 duplicate timestamp group · 0 hits");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows the saved friendly name with the technical condition", async () => {
    const user = userEvent.setup();
    const file = createFile();
    file.ruleResults = file.ruleResults?.map(result => result.ruleIndex === 0
      ? { ...result, name: "Pressure screening" } : result) ?? [];
    render(<TriageMiniChart file={file} onOpen={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Rule details for pump.csv" }));
    expect(screen.getByRole("dialog", { name: "Rule results: pump.csv" }))
      .toHaveTextContent("Pressure screening (Pressure > 11)");
  });

  it("uses a green outline when no rule was violated", () => {
    const theme = createTheme();
    const file = createFile();
    file.matchedRuleCount = 0;
    file.ruleResults = file.ruleResults?.map((result) => ({ ...result, status: "Unmatched" })) ?? [];

    render(
      <ThemeProvider theme={theme}>
        <TriageMiniChart file={file} onOpen={vi.fn()} />
      </ThemeProvider>,
    );

    expect(screen.getByRole("button", { name: "pump.csv, no match" }).parentElement).toHaveStyle({
      borderColor: theme.palette.success.main,
    });
  });

  it("uses a gray outline when a rule was not evaluated", () => {
    const theme = createTheme();
    const file = createFile();
    file.matchedRuleCount = 0;
    file.ruleResults = [
      {
        ruleIndex: 0,
        summary: "Pressure > 11",
        status: "NotApplicable",
        matchCount: 0,
        firstSampleSequence: null,
        firstTimestamp: null,
        detail: "Channel 'Pressure' was not found.",
      },
    ];

    render(
      <ThemeProvider theme={theme}>
        <TriageMiniChart file={file} onOpen={vi.fn()} />
      </ThemeProvider>,
    );

    const chart = screen.getByRole("button", { name: "pump.csv, not evaluated" });
    expect(chart.parentElement).toHaveStyle({ borderColor: theme.palette.grey[500] });
    expect(chart).toHaveTextContent("1 not evaluated");
  });

  it("uses a gray outline when the file failed or no rules were configured", () => {
    const theme = createTheme();
    const failed = createFile();
    failed.status = "Failed";
    failed.error = "The timestamp column could not be read.";
    failed.ruleResults = [];
    failed.matchedRuleCount = null;

    const { rerender } = render(
      <ThemeProvider theme={theme}>
        <TriageMiniChart file={failed} onOpen={vi.fn()} />
      </ThemeProvider>,
    );

    const failedChart = screen.getByRole("button", { name: "pump.csv, not evaluated" });
    expect(failedChart).toHaveTextContent("The timestamp column could not be read.");
    expect(failedChart.textContent?.match(/could not be read/g)).toHaveLength(1);

    const unconfigured = createFile();
    unconfigured.matchedRuleCount = 0;
    unconfigured.ruleResults = [];
    rerender(
      <ThemeProvider theme={theme}>
        <TriageMiniChart file={unconfigured} onOpen={vi.fn()} />
      </ThemeProvider>,
    );

    const chart = screen.getByRole("button", { name: "pump.csv, not evaluated" });
    expect(chart.parentElement).toHaveStyle({ borderColor: theme.palette.grey[500] });
    expect(chart).toHaveTextContent("No rules were configured.");
  });

  it("removes the chart without opening it", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onRemove = vi.fn();
    render(
      <ThemeProvider theme={createTheme()}>
        <TriageMiniChart file={createFile()} onOpen={onOpen} onRemove={onRemove} />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Remove pump.csv" }));

    expect(onRemove).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("stays green when the file has data problems but no rule was violated", () => {
    const theme = createTheme();
    const file = createFile();
    file.matchedRuleCount = 0;
    file.ruleResults = file.ruleResults?.map((result) => ({ ...result, status: "Unmatched" })) ?? [];
    file.importIssues = ["A row was skipped."];
    file.missingData = {
      missingValueCount: 4,
      channelsWithMissingValues: 1,
    };
    file.timestampQuality = {
      cadenceSource: null,
      cadenceNanoseconds: null,
      duplicateGroupCount: 1,
      gapCount: 2,
      missingTimestampCount: 1,
      intervalMinimumNanoseconds: null,
      intervalMaximumNanoseconds: null,
    };

    render(
      <ThemeProvider theme={theme}>
        <TriageMiniChart file={file} onOpen={vi.fn()} />
      </ThemeProvider>,
    );

    expect(screen.getByRole("button", { name: "pump.csv, no match" }).parentElement).toHaveStyle({
      borderColor: theme.palette.success.main,
    });
  });
});
