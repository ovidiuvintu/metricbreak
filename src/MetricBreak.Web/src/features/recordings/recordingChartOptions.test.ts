import { describe, expect, it } from "vitest";
import { createChartTheme } from "../../theme/chartTheme";
import type { InvestigationBookmark } from "../investigations/investigationTypes";
import { TIMELINE_EVENTS_SERIES_ID } from "./chartTimelineMarks";
import { buildFirstSeriesMarkLine, buildRecordingChartOption } from "./recordingChartOptions";

const bookmark: InvestigationBookmark = {
  bookmarkId: "bookmark",
  investigationId: "investigation",
  sampleSequence: 102,
  timestampNanoseconds: 0,
  title: "Pressure change",
  annotation: null,
  createdAtUtc: "",
  modifiedAtUtc: "",
};

function buildOptionsForChannels(
  channels: Array<{ channelId: string; name: string; unit: string | null }>,
  stackedByUnit?: boolean,
) {
  return buildRecordingChartOption({
    channels,
    plotSamples: [
      {
        sequence: 10,
        timestampNanoseconds: "0",
        channels: Object.fromEntries(channels.map((channel, index) => [channel.channelId, index + 10])),
      },
      {
        sequence: 11,
        timestampNanoseconds: "1",
        channels: Object.fromEntries(channels.map((channel, index) => [channel.channelId, index + 11])),
      },
    ],
    selectedChannelIds: channels.map((channel) => channel.channelId),
    rightAxisSet: new Set<string>(),
    hasRightAxis: false,
    chartTheme: createChartTheme("light"),
    currentSequence: null,
    showCursor: false,
    cursorHovered: false,
    previewSequence: null,
    plotPageStart: 10,
    plotPageEnd: 12,
    paletteMode: "light",
    investigationBookmarks: [],
    timelineEvents: [],
    stackedByUnit,
  });
}

describe("recording chart options", () => {
  it("keeps cursor, bookmarks, gaps, and event markers aligned to the sequence axis", () => {
    const { option, eventMarker, seriesColorByChannelId, groupCount } = buildRecordingChartOption({
      channels: [
        { channelId: "pressure", name: "Pressure", unit: "psi" },
        { channelId: "rate", name: "Rate", unit: "bpm" },
      ],
      plotSamples: [
        { sequence: 100, timestampNanoseconds: "0", channels: { pressure: 2500, rate: 30 } },
        { sequence: 101, timestampNanoseconds: "1", channels: { pressure: null, rate: null } },
        { sequence: 102, timestampNanoseconds: "2", channels: { pressure: 3000, rate: 33 } },
      ],
      selectedChannelIds: ["pressure", "rate"],
      rightAxisSet: new Set(["rate"]),
      hasRightAxis: true,
      chartTheme: createChartTheme("light"),
      currentSequence: 100,
      showCursor: true,
      cursorHovered: false,
      previewSequence: 101,
      plotPageStart: 100,
      plotPageEnd: 103,
      paletteMode: "light",
      investigationBookmarks: [bookmark],
      timelineEvents: [
        { name: "Start", sampleSequence: 100, description: null },
        { name: "Outside window", sampleSequence: 103, description: null },
      ],
    });

    expect(groupCount).toBe(1);
    expect(option.xAxis).toMatchObject({ min: 100, max: 102 });
    expect(option.dataZoom[0].xAxisIndex).toBe(0);
    expect(option.series).toMatchObject([
      {
        id: "pressure",
        yAxisIndex: 0,
        lineStyle: { color: seriesColorByChannelId.get("pressure") },
        markLine: { data: [{ xAxis: 101 }, { xAxis: 102, bookmarkSequence: 102 }] },
        markArea: { data: [[{ xAxis: 100.5 }, { xAxis: 101.5 }]] },
      },
      { id: "rate", yAxisIndex: 1 },
      {
        id: TIMELINE_EVENTS_SERIES_ID,
        yAxisIndex: 0,
        data: [{ value: [100, eventMarker?.y], eventName: "Start" }],
      },
    ]);
    expect(eventMarker?.yAxisIndex).toBe(0);
  });

  it("stacks channels by trimmed case-insensitive units and routes each series to its group", () => {
    const channels = [
      { channelId: "pressure", name: "Pressure", unit: " psi " },
      { channelId: "pressure2", name: "Pressure backup", unit: "PSI" },
      { channelId: "rate", name: "inj_rate_BPM", unit: null },
      { channelId: "load", name: "load_lbs", unit: null },
      { channelId: "custom", name: "custom", unit: null },
      { channelId: "custom2", name: "custom2", unit: " " },
      { channelId: "suffix-not-at-end", name: "noise_bpm_other", unit: null },
      { channelId: "metadata-wins", name: "pulse_bpm", unit: "Hz" },
    ];
    const { option, groupCount, seriesColorByChannelId } = buildOptionsForChannels(channels, true);

    expect(groupCount).toBe(7);
    expect(option.yAxis).toMatchObject([
      { name: "psi", gridIndex: 0 },
      { name: "bpm (from name)", gridIndex: 1 },
      { name: "lbs (from name)", gridIndex: 2 },
      { name: "custom", gridIndex: 3 },
      { name: "custom2", gridIndex: 4 },
      { name: "noise_bpm_other", gridIndex: 5 },
      { name: "Hz", gridIndex: 6 },
    ]);
    expect(option.series).toMatchObject([
      { id: "pressure", xAxisIndex: 0, yAxisIndex: 0 },
      { id: "pressure2", xAxisIndex: 0, yAxisIndex: 0 },
      { id: "rate", xAxisIndex: 1, yAxisIndex: 1 },
      { id: "load", xAxisIndex: 2, yAxisIndex: 2 },
      { id: "custom", xAxisIndex: 3, yAxisIndex: 3 },
      { id: "custom2", xAxisIndex: 4, yAxisIndex: 4 },
      { id: "suffix-not-at-end", xAxisIndex: 5, yAxisIndex: 5 },
      { id: "metadata-wins", xAxisIndex: 6, yAxisIndex: 6 },
    ]);
    const grids = option.grid as Array<{ left: number; right: number }>;
    const xAxes = option.xAxis as Array<{
      min: number;
      max: number;
      gridIndex: number;
      axisLabel: { show?: boolean };
    }>;
    expect(grids.map((grid) => [grid.left, grid.right])).toEqual(
      Array.from({ length: groupCount }, () => [88, 20]),
    );
    expect(xAxes.map((axis) => [axis.min, axis.max])).toEqual(
      Array.from({ length: groupCount }, () => [10, 11]),
    );
    expect(xAxes.map((axis) => axis.gridIndex)).toEqual(
      Array.from({ length: groupCount }, (_, index) => index),
    );
    expect(xAxes.slice(0, -1).every((axis) => axis.axisLabel.show === false)).toBe(true);
    expect(xAxes[xAxes.length - 1]?.axisLabel.show).toBe(true);
    expect(option.dataZoom).toMatchObject([
      {
        xAxisIndex: Array.from({ length: groupCount }, (_, index) => index),
      },
    ]);
    expect(seriesColorByChannelId).toEqual(
      buildOptionsForChannels(channels).seriesColorByChannelId,
    );
    expect(seriesColorByChannelId.get("pressure")).toBeTruthy();
  });

  it("keeps inferred suffix groups together while separating unrelated missing units", () => {
    const { option, groupCount } = buildOptionsForChannels([
      { channelId: "bpm1", name: "one_BPM", unit: null },
      { channelId: "bpm2", name: "two_bpm", unit: null },
      { channelId: "unknown1", name: "one", unit: null },
      { channelId: "unknown2", name: "two", unit: null },
    ], true);

    expect(groupCount).toBe(3);
    expect(option.series).toMatchObject([
      { id: "bpm1", xAxisIndex: 0, yAxisIndex: 0 },
      { id: "bpm2", xAxisIndex: 0, yAxisIndex: 0 },
      { id: "unknown1", xAxisIndex: 1, yAxisIndex: 1 },
      { id: "unknown2", xAxisIndex: 2, yAxisIndex: 2 },
    ]);
  });

  it("clips the replay cursor to the zoom viewport while keeping visible bookmarks", () => {
    const markLine = buildFirstSeriesMarkLine({
      cursorSequence: 100,
      pageStart: 100,
      pageEnd: 104,
      seriesLength: 1,
      cursorHovered: false,
      previewSequence: null,
      paletteMode: "light",
      bookmarks: [bookmark],
      visibleMin: 101,
      visibleMax: 103,
    });

    expect(markLine?.data).toMatchObject([{ xAxis: 102, bookmarkSequence: 102 }]);
  });
});
