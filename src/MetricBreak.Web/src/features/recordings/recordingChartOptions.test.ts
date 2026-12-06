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

describe("recording chart options", () => {
  it("keeps cursor, bookmarks, gaps, and event markers aligned to the sequence axis", () => {
    const { option, eventMarker, seriesColorByChannelId } = buildRecordingChartOption({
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

    expect(option.xAxis).toMatchObject({ min: 100, max: 102 });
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
