import { describe, expect, it } from "vitest";

import {
  bookmarkChartRightNames,
  bookmarkSampleWindow,
  captureBookmarkChart,
  resolveBookmarkWindow,
} from "./bookmarkChartState";

const channels = [
  { channelId: "p", name: "Pressure" },
  { channelId: "r", name: "Rate" },
];

describe("resolveBookmarkWindow", () => {
  it("uses a short span when the chart shows the whole recording", () => {
    expect(resolveBookmarkWindow(100, 200, {
      pageStart: 0,
      dataZoomStartPercent: 0,
      dataZoomEndPercent: 100,
    })).toEqual(bookmarkSampleWindow(100, 200));
  });

  it("keeps a zoomed window that contains the sample", () => {
    const window = resolveBookmarkWindow(600, 20_000, {
      pageStart: 0,
      dataZoomStartPercent: 10,
      dataZoomEndPercent: 20,
    });

    expect(window).not.toBeNull();
    expect(window!.start).toBeLessThanOrEqual(600);
    expect(window!.start + window!.count).toBeGreaterThan(600);
    expect(window!.count).toBeLessThan(800);
  });

  it("uses a short span when the page is not zoomed", () => {
    expect(resolveBookmarkWindow(100, 20_000, {
      pageStart: 0,
      dataZoomStartPercent: 0,
      dataZoomEndPercent: 100,
    })).toEqual(bookmarkSampleWindow(100, 20_000));
  });

  it("uses the short span when the zoom does not contain the sample", () => {
    expect(resolveBookmarkWindow(100, 20_000, {
      pageStart: 0,
      dataZoomStartPercent: 10,
      dataZoomEndPercent: 20,
    })).toEqual(bookmarkSampleWindow(100, 20_000));
  });
});

describe("captureBookmarkChart", () => {
  it("stores the selected channels, pins, and the zoomed window", () => {
    const chart = captureBookmarkChart({
      sampleSequence: 600,
      sampleCount: 20_000,
      channels,
      selectedChannelIds: ["p", "r"],
      axisPins: { p: "right" },
      rightAxisChannelIds: ["p", "r"],
      viewport: {
        pageStart: 0,
        dataZoomStartPercent: 10,
        dataZoomEndPercent: 20,
      },
    });

    expect(chart?.channelNames).toEqual(["Pressure", "Rate"]);
    expect(chart?.axisPins).toEqual([{ channelName: "Pressure", side: "right" }]);
    expect(chart?.rightAxisNames).toEqual(["Pressure", "Rate"]);
    expect(bookmarkChartRightNames(chart!)).toEqual(["Pressure", "Rate"]);
    expect(chart!.windowStart).toBeLessThanOrEqual(600);
    expect(chart!.windowStart + chart!.windowCount).toBeGreaterThan(600);
  });

  it("lets an explicit left pin override a saved right axis", () => {
    expect(bookmarkChartRightNames({
      windowStart: 0,
      windowCount: 10,
      channelNames: ["Pressure", "Rate"],
      rightAxisNames: ["Pressure", "Rate"],
      axisPins: [{ channelName: "Pressure", side: "left" }],
    })).toEqual(["Rate"]);
  });
});
