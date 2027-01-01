import { describe, expect, it } from "vitest";
import { init, setPlatformAPI } from "echarts";
import { createChartTheme } from "../../theme/chartTheme";
import { colors } from "../../theme/tokens";
import type { InvestigationBookmark } from "../investigations/investigationTypes";
import { panYAxisRange, readYAxisPanLayout, readYAxisWheelTarget, yAxisZoomKey, zoomYAxisRange, type YAxisRanges, type YAxisPanLayout } from "./chartYAxisZoom";
import { TIMELINE_EVENTS_SERIES_ID } from "./chartTimelineMarks";
import { buildFirstSeriesMarkLine, buildRecordingChartOption, formatChannelSeriesLabel } from "./recordingChartOptions";
import type { ChartSamplingGap } from "./chartSamplingGaps";

function gap(beforeSequence: number, afterSequence: number): ChartSamplingGap {
  return { classification: "RecordingGap", beforeSequence, afterSequence,
    previousTimestampNanoseconds: "1000000000", nextTimestampNanoseconds: "32000000000",
    observedIntervalNanoseconds: "31000000000", expectedIntervalNanoseconds: "1000000000",
    estimatedExcessIntervalNanoseconds: "30000000000" };
}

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
  selectedChannelIds = channels.map((channel) => channel.channelId),
  rightAxisSet = new Set<string>(),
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
    selectedChannelIds,
    rightAxisSet,
    hasRightAxis: rightAxisSet.size > 0,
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
  it.each(
    (["light", "dark"] as const).flatMap(paletteMode =>
      (["single", "dual", "right-only", "stacked"] as const).map(layout => ({ paletteMode, layout }))),
  )(
    "renders independent hover pointers from actual axis coordinates ($paletteMode, $layout)", ({ paletteMode, layout }) => {
      setPlatformAPI({ measureText: text => ({ width: text.length * 7 }) });
      const chart = init(null, null, { renderer: "svg", ssr: true, width: 800, height: 500 });
      const channels = [
        { channelId: "pressure", name: "Pressure", unit: "psi" },
        { channelId: "rate", name: "Rate", unit: "bpm" },
      ];
      const selectedChannelIds = layout === "single" ? ["pressure"] : layout === "right-only" ? ["rate"] : ["pressure", "rate"];
      const rightAxisSet = new Set(layout === "dual" || layout === "right-only" ? ["rate"] : []);
      const stackedByUnit = layout === "stacked";
      const key0 = yAxisZoomKey(stackedByUnit ? "stacked" : "left", ["pressure"])!;
      const key1 = yAxisZoomKey(stackedByUnit ? "stacked" : "right", ["rate"])!;
      const result = buildRecordingChartOption({
        channels,
        plotSamples: Array.from({ length: 20 }, (_, sequence) => ({
          sequence, timestampNanoseconds: String(sequence),
          channels: { pressure: 1000 + sequence * 100, rate: 10 + sequence },
        })),
        selectedChannelIds, rightAxisSet, hasRightAxis: rightAxisSet.size > 0,
        chartTheme: createChartTheme(paletteMode), currentSequence: 7, showCursor: true, cursorHovered: false,
        previewSequence: null, plotPageStart: 0, plotPageEnd: 20, paletteMode,
        investigationBookmarks: [], timelineEvents: [],
        tooltipsEnabled: false, stackedByUnit,
        yAxisRanges: { [key0]: { min: 1000, max: 3000 }, [key1]: { min: 10, max: 30 } },
      });
      type Pointer = { show?: boolean; status?: string; value?: number; type?: string; label: { show: boolean } };
      const pointers = (axis: "xAxis" | "yAxis") =>
        (chart.getOption()[axis] as Array<{ axisPointer: Pointer }>).map(a => a.axisPointer);
      try {
        chart.setOption(result.option);
        expect(chart.getOption().axisPointer).toMatchObject([{ triggerTooltip: false, triggerEmphasis: false }]);
        chart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, start: 20, end: 80 });
        const zoomBefore = chart.getOption().dataZoom;
        const markersBefore = chart.getOption().series;
        const xIndex = stackedByUnit ? 1 : 0;
        const yIndex = stackedByUnit || layout === "right-only" ? 1 : 0;
        const x = chart.convertToPixel({ xAxisIndex: xIndex }, 12) as number;
        const y = chart.convertToPixel({ yAxisIndex: yIndex }, yIndex === 0 ? 1678 : 23) as number;
        chart.dispatchAction({ type: "updateAxisPointer", currTrigger: "mousemove", x, y });
        const xp = pointers("xAxis"), yp = pointers("yAxis");
        expect(xp.every(p => p.status === "show" && Math.abs(p.value! - 12) < 1e-8)).toBe(true);
        expect(xp.map(p => p.label.show)).toEqual(stackedByUnit ? [false, true] : [true]);
        const badgeStyle = {
          color: paletteMode === "dark" ? colors.gray[900] : "#FFFFFF",
          backgroundColor: paletteMode === "dark" ? colors.blue[400] : colors.blue[700],
          fontWeight: 600,
        };
        for (const pointer of [...xp, ...yp].filter(p => p.status === "show" && p.label.show)) {
          expect(pointer.label).toMatchObject(badgeStyle);
        }
        expect(chart.renderToSVGString().toLowerCase()).toContain(badgeStyle.backgroundColor.toLowerCase());
        for (const [i, pointer] of yp.entries()) {
          if ((stackedByUnit || layout === "right-only") && i === 0) {
            expect(pointer.status).not.toBe("show");
          } else {
            expect(pointer.status).toBe("show");
            expect(pointer.value).toBeCloseTo(chart.convertFromPixel({ yAxisIndex: i }, y) as number, 8);
            expect(pointer.label.show).toBe(true);
          }
        }
        if (layout === "dual") {
          expect(yp.map(p => p.type)).toEqual(["line", "none"]);
          // The right axis is label-only; its corresponding value is not
          // copied from the left axis.
          expect(yp[1].value).not.toBe(yp[0].value);
          expect(chart.renderToSVGString()).toContain(">1,678<");
          expect(chart.renderToSVGString()).toContain(">17<");
        }
        if (layout === "right-only") expect(yp[1].type).toBe("line");
        if (layout === "stacked") {
          // Move into the first subplot: the other Y pointer must disappear.
          chart.dispatchAction({ type: "updateAxisPointer", currTrigger: "mousemove",
            x: chart.convertToPixel({ xAxisIndex: 0 }, 12),
            y: chart.convertToPixel({ yAxisIndex: 0 }, 1678) });
          expect(pointers("yAxis").map(p => p.status)).toEqual(["show", "hide"]);
        }
        expect(chart.getOption().dataZoom).toEqual(zoomBefore);
        expect(chart.getOption().series).toEqual(markersBefore);
        chart.dispatchAction({ type: "updateAxisPointer", currTrigger: "leave" });
        expect([...pointers("xAxis"), ...pointers("yAxis")].some(p => p.status === "show")).toBe(false);
      } finally { chart.dispose(); }
    },
  );

  it.each(["single", "dual-left", "dual-right", "right-only", "stacked"] as const)(
    "uses readable automatic ticks for zero telemetry with an end marker (%s)", (layout) => {
      setPlatformAPI({ measureText: text => ({ width: text.length * 7 }) });
      const chart = init(null, null, { renderer: "svg", ssr: true, width: 900, height: 500 });
      const channels = [
        { channelId: "rate", name: "Slurry_Rate_bpm", unit: "bbl/min" },
        { channelId: "pressure", name: "Treating_Pressure_psi", unit: "psi" },
        { channelId: "wellhead", name: "Wellhead_Pressure_psi", unit: "psi" },
      ];
      const selectedChannelIds = layout === "single" || layout === "right-only"
        ? ["rate"] : ["rate", "pressure", "wellhead"];
      const rightAxisSet = new Set(layout === "dual-left" ? ["pressure", "wellhead"] :
        layout === "dual-right" || layout === "right-only" ? ["rate"] : []);
      const stackedByUnit = layout === "stacked";
      const axisIndex = rightAxisSet.has("rate") ? 1 : 0;
      const key = yAxisZoomKey(stackedByUnit ? "stacked" : axisIndex === 1 ? "right" : "left", ["rate"])!;
      const build = (rate: number[], yAxisRanges: YAxisRanges = {}, event = true) => buildRecordingChartOption({
        channels,
        plotSamples: Array.from({ length: 800 }, (_, index) => ({
          sequence: 10000 + index, timestampNanoseconds: String(index),
          channels: { rate: rate[index % rate.length], pressure: 3158 - index * 0.16, wellhead: 3132 - index * 0.14 },
        })),
        selectedChannelIds, rightAxisSet, hasRightAxis: rightAxisSet.size > 0,
        chartTheme: createChartTheme("dark"), currentSequence: 9578, showCursor: true, cursorHovered: false,
        previewSequence: null, plotPageStart: 10000, plotPageEnd: 10800, paletteMode: "dark",
        investigationBookmarks: [], timelineEvents: event ? [{ sampleSequence: 10799, name: "Recording end", description: null }] : [],
        stackedByUnit, yAxisRanges,
      });
      const apply = (result: ReturnType<typeof build>) => {
        chart.setOption(result.option, { replaceMerge: ["series", "yAxis", "xAxis", "grid"] });
        return result;
      };
      const renderedAxis = () => (chart as unknown as {
        getModel(): { getComponent(type: string, index: number): { axis: {
          scale: { getExtent(): [number, number] };
          getViewLabels(): { formattedLabel: string; tick: { value: number } }[];
        } } };
      }).getModel().getComponent("yAxis", axisIndex).axis;
      try {
        const initial = apply(build([0]));
        expect(renderedAxis().scale.getExtent()).toEqual([0, 1]);
        const labels = renderedAxis().getViewLabels().map(label => label.formattedLabel);
        expect(labels).toEqual(["0", "0.2", "0.4", "0.6", "0.8", "1"]);
        expect(initial.option.series).toContainEqual(expect.objectContaining({
          id: "rate", data: Array.from({ length: 800 }, (_, index) => [10000 + index, 0]),
        }));
        if (initial.eventMarker?.yAxisIndex === axisIndex) {
          expect(initial.eventMarker.y).toBeCloseTo(0.08);
        }

        // The zero axis uses the same fallback without an event annotation.
        apply(build([0], {}, false));
        expect(renderedAxis().scale.getExtent()).toEqual([0, 1]);
        chart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, start: 10, end: 90 });
        const range = { min: -0.25, max: 0.25 };
        const zoomed = apply(build([0], { [key]: range }));
        expect(renderedAxis().scale.getExtent()).toEqual([-0.25, 0.25]);
        expect(new Set(renderedAxis().getViewLabels().map(label => label.formattedLabel)).size).toBeGreaterThan(3);
        if (zoomed.eventMarker?.yAxisIndex === axisIndex) {
          expect(zoomed.eventMarker.y).toBeCloseTo(-0.21);
        }
        expect(chart.getOption().dataZoom).toMatchObject([{ start: 10, end: 90 }]);

        // Fit Y clears the manual bounds; a later nonzero page also clears
        // the zero-only fallback instead of inheriting 0–1 via option merging.
        apply(build([0]));
        expect(renderedAxis().scale.getExtent()).toEqual([0, 1]);
        apply(build([0, 2e-11, 4e-11, 8e-11]));
        const [min, max] = renderedAxis().scale.getExtent();
        expect(min).toBeLessThanOrEqual(0);
        expect(max).toBeGreaterThanOrEqual(8e-11);
        expect(max).toBeLessThan(1e-7);
        const tiny = renderedAxis().getViewLabels();
        expect(tiny.length).toBeGreaterThan(2);
        expect(new Set(tiny.map(label => label.formattedLabel)).size).toBe(tiny.length);
        expect(tiny.every(label => label.tick.value === 0 || label.formattedLabel !== "0")).toBe(true);
      } finally { chart.dispose(); }
    },
  );

  it.each([
    [0.0001, 0.00010002],
    [10000.01, 10000.02],
    [10000, 10000],
    [1e-12, 2e-12],
    [1e-12, 1e-12],
  ])("does not round away automatically scaled narrow measurements (%s to %s)", (min, max) => {
    setPlatformAPI({ measureText: text => ({ width: text.length * 7 }) });
    const chart = init(null, null, { renderer: "svg", ssr: true, width: 900, height: 500 });
    try {
      const build = (event: boolean) => buildRecordingChartOption({
        channels: [{ channelId: "signal", name: "Signal", unit: null }],
        plotSamples: [{ sequence: 0, timestampNanoseconds: "0", channels: { signal: min } },
          { sequence: 1, timestampNanoseconds: "1", channels: { signal: max } }],
        selectedChannelIds: ["signal"], rightAxisSet: new Set(), hasRightAxis: false,
        chartTheme: createChartTheme("dark"), currentSequence: 0, showCursor: false, cursorHovered: false,
        previewSequence: null, plotPageStart: 0, plotPageEnd: 2, paletteMode: "dark",
        investigationBookmarks: [], timelineEvents: event ? [{ sampleSequence: 1, name: "End", description: null }] : [],
      });
      const axis = () => (chart as unknown as { getModel(): { getComponent(type: string, index: number):
        { axis: { scale: { getExtent(): [number, number] }; getViewLabels(): { formattedLabel: string }[] } } } }).getModel().getComponent("yAxis", 0).axis;
      chart.setOption(build(false).option);
      const previous = axis().scale.getExtent();
      const withEvent = build(true);
      chart.setOption(withEvent.option, { replaceMerge: ["series", "yAxis", "xAxis", "grid"] });
      expect(axis().scale.getExtent()).toEqual(previous);
      expect(withEvent.eventMarker!.y).toBeGreaterThanOrEqual(min);
      expect(withEvent.eventMarker!.y).toBeLessThanOrEqual(max);
      const labels = axis().getViewLabels().map(label => label.formattedLabel);
      expect(labels.length).toBeGreaterThan(2);
      expect(new Set(labels).size).toBe(labels.length);
    } finally { chart.dispose(); }
  });

  it.each([false, true])("keeps X zoom and event markers while applying and clearing independent Y ranges (stacked: %s)", (stackedByUnit) => {
    setPlatformAPI({ measureText: text => ({ width: text.length * 7 }) });
    const chart = init(null, null, { renderer: "svg", ssr: true, width: 800, height: 500 });
    const channels = [
      { channelId: "pressure", name: "Pressure", unit: "psi" },
      { channelId: "rate", name: "Rate", unit: "bpm" },
    ];
    const build = (yAxisRanges: YAxisRanges = {}) => buildRecordingChartOption({
      channels, plotSamples: Array.from({ length: 20 }, (_, sequence) => ({
        sequence, timestampNanoseconds: String(sequence),
        channels: { pressure: 10000 + sequence / 100, rate: 10 + sequence / 10 },
      })),
      selectedChannelIds: ["pressure", "rate"], rightAxisSet: new Set(["rate"]), hasRightAxis: true,
      chartTheme: createChartTheme("light"), currentSequence: 10, showCursor: true, cursorHovered: false,
      previewSequence: null, plotPageStart: 0, plotPageEnd: 20, paletteMode: "light",
      investigationBookmarks: [], timelineEvents: [{ sampleSequence: 10, name: "Test", description: null }],
      stackedByUnit, yAxisRanges,
    });
    const apply = (result: ReturnType<typeof build>) =>
      chart.setOption(result.option, { replaceMerge: ["series", "yAxis", "xAxis", "grid"] });
    const readAxes = () => chart.getOption().yAxis as { min?: number; max?: number; minInterval?: number }[];
    const key = yAxisZoomKey(stackedByUnit ? "stacked" : "left", ["pressure"])!;
    try {
      const initial = build();
      apply(initial);
      const initialAxes = readAxes();
      const right = initialAxes[1].max;
      chart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, start: 20, end: 80 });
      // Use real ECharts geometry and conversion to verify the gesture reads
      // the actual rendered range (not the raw sample extent).
      const x = chart.convertToPixel({ xAxisIndex: 0 }, 6) as number;
      const y = chart.convertToPixel({ yAxisIndex: 0 }, 10000.1) as number;
      const target = readYAxisWheelTarget(chart, initial.axisZoomKeys, stackedByUnit, x, y, true)!;
      expect(target.key).toBe(key);
      expect(target.anchor).toBeCloseTo(10000.1, 6);
      expect(zoomYAxisRange(target.range, target.anchor, 0.85)).not.toBeNull();
      // A broad zoom renders integer bounds and enforces whole-unit ticks.
      const whole = build({ [key]: { min: 2725, max: 8866 } });
      apply(whole);
      expect(readAxes()[0]).toMatchObject({ min: 2725, max: 8866, minInterval: 1 });
      const wholeAxis = Array.isArray(whole.option.yAxis) ? whole.option.yAxis[0] : whole.option.yAxis;
      const integerText = wholeAxis.axisLabel.formatter(8866);
      expect(integerText).toBe((8866).toLocaleString());
      expect(wholeAxis.axisLabel.formatter(2725)).toBe((2725).toLocaleString());

      const range = { min: 10000.08, max: 10000.12 };
      const zoomed = build({ [key]: range });
      apply(zoomed);
      expect(readAxes()[0]).toMatchObject(range);
      expect(readAxes()[0].minInterval == null).toBe(true);
      expect(readAxes()[1].max).toBe(right);
      const formatter = (Array.isArray(zoomed.option.yAxis) ? zoomed.option.yAxis[0] : zoomed.option.yAxis).axisLabel.formatter;
      expect(formatter(10000.08)).not.toBe(formatter(10000.09));
      expect(formatter(10000.080000000002)).toBe(formatter(10000.08));
      expect(zoomed.eventMarker?.y).toBeGreaterThan(range.min);
      expect(zoomed.eventMarker?.y).toBeLessThan(range.max);
      expect(chart.getOption().dataZoom).toMatchObject([{ start: 20, end: 80 }]);
      // Regression: a translated fractional axis used to receive bounds
      // such as 0.12000000000000001, triggering ECharts' scale assertion.
      const secondKey = yAxisZoomKey(stackedByUnit ? "stacked" : "right", ["rate"])!;
      const panned = panYAxisRange({ min: 0.1, max: 0.2 }, 40, 200)!;
      expect(panned).toEqual({ min: 0.12, max: 0.22 });
      apply(build({ [key]: range, [secondKey]: panned }));
      expect(readAxes()[1]).toMatchObject(panned);
      expect(readAxes()[0]).toMatchObject(range);
      expect(chart.getOption().dataZoom).toMatchObject([{ start: 20, end: 80 }]);

      // React option replacement must restore automatic bounds, not keep
      // previously merged min/max values.
      apply(build());
      expect(readAxes()[0].min == null).toBe(true);
      expect(readAxes()[0].max == null).toBe(true);
      expect(readAxes()[0].minInterval == null).toBe(true);
      expect(readAxes()[1].max).toBe(right);
      expect(chart.getOption().dataZoom).toMatchObject([{ start: 20, end: 80 }]);
    } finally { chart.dispose(); }
  });

  it.each(["single", "left", "right", "stacked"] as const)(
    "keeps the plot frame and replay X position fixed across Y label digit boundaries (%s)", (layout) => {
      setPlatformAPI({ measureText: text => ({ width: text.length * 7 }) });
      const chart = init(null, null, { renderer: "svg", ssr: true, width: 800, height: 500 });
      const channels = [
        { channelId: "pressure", name: "Pressure", unit: "psi" },
        { channelId: "rate", name: "Rate", unit: "bpm" },
      ];
      const selectedChannelIds = layout === "single" ? ["pressure"] : ["pressure", "rate"];
      const rightAxisSet = new Set(layout === "single" ? [] : layout === "right" ? ["pressure"] : ["rate"]);
      const key = yAxisZoomKey(layout === "single" ? "left" : layout, ["pressure"])!;
      const targetIndex = layout === "right" ? 1 : 0;
      const build = (range?: { min: number; max: number }, lockedYAxisLayout?: YAxisPanLayout) => buildRecordingChartOption({
        channels, plotSamples: Array.from({ length: 20 }, (_, sequence) => ({
          sequence, timestampNanoseconds: String(sequence),
          channels: { pressure: 9700 + sequence * 5, rate: 10 + sequence },
        })),
        selectedChannelIds, rightAxisSet, hasRightAxis: rightAxisSet.size > 0,
        chartTheme: createChartTheme("light"), currentSequence: 10, showCursor: true, cursorHovered: false,
        previewSequence: null, plotPageStart: 0, plotPageEnd: 20, paletteMode: "light",
        investigationBookmarks: [], timelineEvents: [], stackedByUnit: layout === "stacked",
        yAxisRanges: range ? { [key]: range } : {}, lockedYAxisLayout,
      });
      const apply = (range?: { min: number; max: number }, lock?: YAxisPanLayout) => {
        const result = build(range, lock);
        chart.setOption(result.option, { replaceMerge: ["series", "yAxis", "xAxis", "grid"] });
        return result;
      };
      // Measure rendered coordinates, not just the generated grid settings:
      // ECharts' auto label containment can resize even an unchanged grid option.
      const frame = () => {
        const model = (chart as unknown as {
          getModel: () => { getComponent: (type: string, index: number) => {
            coordinateSystem: { getRect: () => { x: number; y: number; width: number; height: number } };
          } };
        }).getModel();
        return Array.from({ length: layout === "stacked" ? 2 : 1 }, (_, index) => {
          const { x, y, width, height } = model.getComponent("grid", index).coordinateSystem.getRect();
          return { x, y, width, height, replayX: chart.convertToPixel({ xAxisIndex: index }, 10) };
        });
      };
      try {
        apply();
        chart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, start: 20, end: 80 });
        const autoFrame = frame();
        // Reserve enough room for new digits without wasting chart space.
        expect(autoFrame[0].x).toBe(layout === "stacked" ? 80 : 56);
        expect(autoFrame[0].width).toBe(layout === "stacked" ? 688 : layout === "single" ? 712 : 688);
        const lock = readYAxisPanLayout(chart, autoFrame.length)!;
        expect(lock).toHaveLength(autoFrame.length);
        for (const range of [
          { min: 9399, max: 9999 },
          { min: 9400, max: 10000 },
          { min: 9401, max: 10001 },
          { min: -9999, max: -9399 },
          { min: -10000, max: -9400 },
          { min: 99399, max: 99999 },
          { min: 99400, max: 100000 },
          { min: -100000, max: -99400 },
          { min: 9999.95, max: 9999.99 },
          { min: 9999.97, max: 10000.01 },
          { min: 100000000.0001, max: 100000000.0002 },
        ]) {
          const { option } = apply(range, lock);
          const axis = (Array.isArray(option.yAxis) ? option.yAxis : [option.yAxis])[targetIndex];
          expect(axis.axisLabel.formatter(range.max)).toBe(range.max.toLocaleString(undefined, { maximumFractionDigits: 8 }));
          expect(axis.axisLabel.width).toBe(48);
          expect(axis.axisLabel.overflow).toBe("truncate");
          expect(frame()).toEqual(autoFrame);
          expect(chart.getOption().dataZoom).toMatchObject([{ start: 20, end: 80 }]);
        }
        // Typical integer labels fit the compact margins even after release.
        for (const range of [{ min: 9399, max: 9999 }, { min: 9400, max: 10000 }]) {
          apply(range);
          expect(frame()).toEqual(autoFrame);
        }
        // An exceptionally long precise label can grow its gutter after
        // release, and must no longer have any active-drag ellipsis.
        apply({ min: 100000000.0001, max: 100000000.0002 });
        expect(frame()[0].width).toBeLessThan(autoFrame[0].width);
        const axes = chart.getOption().yAxis as Array<{ axisLabel: { width?: number; overflow?: string } }>;
        expect(axes[targetIndex].axisLabel.width == null).toBe(true);
        expect(axes[targetIndex].axisLabel.overflow).not.toBe("truncate");
        apply();
        expect(frame()).toEqual(autoFrame);
      } finally { chart.dispose(); }
    },
  );

  it.each([false, true])("clears stale cursor and bookmark markers when the first plotted channel changes (stacked: %s)", (stackedByUnit) => {
    // Use real ECharts option merging, not just the generated option. Matched
    // series retain their previous index and marker options during replaceMerge.
    setPlatformAPI({ measureText: text => ({ width: text.length * 7 }) });
    const chart = init(null, null, { renderer: "svg", ssr: true, width: 800, height: 500 });
    const channels = [
      { channelId: "pressure", name: "Pressure", unit: "psi" },
      { channelId: "rate", name: "Rate", unit: "bpm" },
    ];
    const update = (selectedChannelIds: string[], currentSequence: number, showCursor = true, investigationBookmarks = [bookmark]) => {
      const { option } = buildRecordingChartOption({
        channels,
        plotSamples: Array.from({ length: 10 }, (_, i) => ({
          sequence: 100 + i, timestampNanoseconds: String(i),
          channels: { pressure: 2500 + i, rate: 30 + i },
        })),
        selectedChannelIds, rightAxisSet: new Set<string>(), hasRightAxis: false,
        chartTheme: createChartTheme("light"), currentSequence, showCursor,
        cursorHovered: false, previewSequence: null, plotPageStart: 100, plotPageEnd: 110,
        paletteMode: "light", investigationBookmarks, timelineEvents: [], stackedByUnit,
      });
      chart.setOption(option, { replaceMerge: ["series", "yAxis", "xAxis", "grid"] });
    };
    const markers = () => (chart.getOption().series as Array<{
      id: string; markLine?: { data: Array<{ xAxis: number; bookmarkSequence?: number }> };
    }>).flatMap(series => (series.markLine?.data ?? []).map(marker => ({
      seriesId: series.id, xAxis: marker.xAxis, bookmark: marker.bookmarkSequence !== undefined,
    })));
    try {
      update(["rate"], 101);
      expect(markers()).toEqual([
        { seriesId: "rate", xAxis: 101, bookmark: false },
        { seriesId: "rate", xAxis: 102, bookmark: true },
      ]);
      update(["pressure", "rate"], 106);
      expect(markers()).toEqual([
        { seriesId: "pressure", xAxis: 106, bookmark: false },
        { seriesId: "pressure", xAxis: 102, bookmark: true },
      ]);
      expect(chart.renderToSVGString().match(/stroke="#f59e0b"/gi)).toHaveLength(1);
      update(["pressure", "rate"], 107, false);
      expect(markers()).toEqual([{ seriesId: "pressure", xAxis: 102, bookmark: true }]);
      update(["pressure", "rate"], 107, false, []);
      expect(markers()).toEqual([]);
      update(["rate"], 108, true, []);
      expect(markers()).toEqual([{ seriesId: "rate", xAxis: 108, bookmark: false }]);
    } finally {
      chart.dispose();
    }
  });

  it("keeps recording colors when channels are hidden or move between axes", () => {
    const channels = [
      { channelId: "pressure", name: "Treating pressure", unit: "psi" },
      { channelId: "rate", name: "Slurry rate", unit: "bpm" },
      { channelId: "backup", name: "Slurry rate backup", unit: "bpm" },
    ];
    const full = buildOptionsForChannels(channels);
    const narrowed = buildOptionsForChannels(channels, false, ["backup", "pressure"], new Set(["backup"]));

    expect(narrowed.seriesColorByChannelId).toEqual(full.seriesColorByChannelId);
    expect(narrowed.option.series).toContainEqual(expect.objectContaining({
      id: "backup",
      yAxisIndex: 1,
      lineStyle: expect.objectContaining({ color: full.seriesColorByChannelId.get("backup"), type: [8, 5] }),
    }));
  });
  it("separates channel names from their axis labels", () => {
    const channel = { channelId: "pressure", name: "Pressure", unit: "psi" };

    expect(formatChannelSeriesLabel(channel, true, true)).toBe("Pressure (psi) \u2014 Right Y-axis");
    expect(formatChannelSeriesLabel(channel, false, true)).toBe("Pressure (psi) \u2014 Left Y-axis");
  });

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
      selectedTimelineEventSequence: 100,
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
    expect(option.series[2]).toMatchObject({
      symbolSize: expect.any(Function),
      itemStyle: expect.any(Function),
    });
  });

  it.each([false, true])("breaks numeric traces and marks timestamp gaps in every plot (stacked: %s)", (stackedByUnit) => {
    const plotSamples = Array.from({ length: 30 }, (_, sequence) => ({
      sequence,
      timestampNanoseconds: String((sequence + (sequence >= 15 ? 30 : 0)) * 1000000000),
      channels: { pressure: sequence + 100, rate: sequence + 20 },
    }));
    const { option } = buildRecordingChartOption({
      channels: [{ channelId: "pressure", name: "Pressure", unit: "psi" }, { channelId: "rate", name: "Rate", unit: "bpm" }],
      plotSamples, selectedChannelIds: ["pressure", "rate"], rightAxisSet: new Set(), hasRightAxis: false,
      chartTheme: createChartTheme("light"), currentSequence: 15, showCursor: true, cursorHovered: false,
      previewSequence: null, plotPageStart: 0, plotPageEnd: 30, paletteMode: "light",
      investigationBookmarks: [], timelineEvents: [], stackedByUnit, samplingGaps: [gap(14, 15)],
    });
    const gapArea = [[{
      xAxis: 14.25, itemStyle: { borderWidth: 2 }, label: { show: true, formatter: "Recording gap: 31s" },
    }, { xAxis: 14.75 }]];
    expect(option.series[0]).toMatchObject({ connectNulls: false, markLine: { data: [{ xAxis: 15 }] },
      markArea: { data: gapArea },
      data: expect.arrayContaining([[14.5, null], [15, 115]]) });
    expect(option.series[1]).toMatchObject({ data: expect.arrayContaining([[14.5, null]]) });
    if (stackedByUnit) expect(option.series[1]).toMatchObject({ markArea: { data: gapArea } });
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
      Array.from({ length: groupCount }, () => [80, 32]),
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

  it.each(["Unix", "Elapsed"] as const)("preserves sequence coordinates regardless of %s timestamp origin", (origin) => {
    const epoch = origin === "Unix" ? BigInt(Date.parse("2026-11-22T09:59:58Z")) * 1_000_000n : 0n;
    const plotSamples = [0n, 1_000_000_000n, 62_000_000_000n].map((offset, index) => ({
      sequence: 100 + index, timestampNanoseconds: String(epoch + offset), channels: { pressure: 100 + index },
    }));
    const { option } = buildRecordingChartOption({
      channels: [{ channelId: "pressure", name: "Pressure", unit: "psi" }],
      plotSamples, selectedChannelIds: ["pressure"], rightAxisSet: new Set(), hasRightAxis: false,
      chartTheme: createChartTheme("light"), currentSequence: 101, showCursor: true, cursorHovered: false,
      previewSequence: null, plotPageStart: 100, plotPageEnd: 103, paletteMode: "light",
      investigationBookmarks: [bookmark], timelineEvents: [{ sampleSequence: 102, name: "Resume", description: null }],
      samplingGaps: [gap(101, 102)],
    });
    expect(option.xAxis).toMatchObject({ type: "value", name: "Sequence", min: 100, max: 102 });
    expect(option.series[0]).toMatchObject({
      data: [[100, 100], [101, 101], [101.5, null], [102, 102]],
      markArea: { data: [[{ xAxis: 101.25 }, { xAxis: 101.75 }]] },
      markLine: { data: [{ xAxis: 101 }, { xAxis: 102, bookmarkSequence: 102 }] },
    });
    expect(option.series[1]).toMatchObject({ data: [{ value: [102, expect.any(Number)], sampleSequence: 102 }] });
  });

  it.each(["light", "dark"] as const)("keeps channel dropouts separate from shared gaps in %s mode", (paletteMode) => {
    const plotSamples = [10, null, 20, 30].map((pressure, sequence) => ({
      sequence, timestampNanoseconds: String(sequence === 0 ? 0 : sequence === 1 ? 0 : sequence * 1000000000),
      channels: { pressure, rate: sequence + 2 },
    }));
    const input = {
      channels: [{ channelId: "pressure", name: "Pressure", unit: "psi" }, { channelId: "rate", name: "Rate", unit: "bpm" }],
      plotSamples, selectedChannelIds: ["pressure", "rate"], rightAxisSet: new Set<string>(), hasRightAxis: false,
      chartTheme: createChartTheme(paletteMode), currentSequence: 1, showCursor: true, cursorHovered: false,
      previewSequence: null, plotPageStart: 0, plotPageEnd: 4, paletteMode, investigationBookmarks: [], timelineEvents: [],
    };
    const continuous = buildRecordingChartOption(input).option;
    expect(continuous.series[0]).toMatchObject({ connectNulls: false, data: [[0, 10], [1, null], [2, 20], [3, 30]], markArea: { data: [] } });
    expect(continuous.series[1]).toMatchObject({ data: [[0, 2], [1, 3], [2, 4], [3, 5]] });
    const discontinuous = buildRecordingChartOption({ ...input, samplingGaps: [gap(2, 3)] }).option;
    expect(discontinuous.series[0]).toMatchObject({ data: [[0, 10], [1, null], [2, 20], [2.5, null], [3, 30]] });
    expect(discontinuous.series[1]).toMatchObject({ data: [[0, 2], [1, 3], [2, 4], [2.5, null], [3, 5]] });
    expect(discontinuous.series).toHaveLength(2);
    expect(plotSamples[1].channels.pressure).toBeNull();
  });

  it("combines one marker per sequence without merging different samples at the same timestamp", () => {
    const markLine = buildFirstSeriesMarkLine({
      cursorSequence: null, pageStart: 100, pageEnd: 104, seriesLength: 1,
      cursorHovered: false, previewSequence: null, paletteMode: "light",
      bookmarks: [bookmark, { ...bookmark, bookmarkId: "second" },
        { ...bookmark, bookmarkId: "next", sampleSequence: 103 }],
    });
    expect(markLine?.data).toMatchObject([
      { xAxis: 102, bookmarkSequence: 102, emphasis: { label: { formatter: "2 bookmarks at sample 102" } } },
      { xAxis: 103, bookmarkSequence: 103 },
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
