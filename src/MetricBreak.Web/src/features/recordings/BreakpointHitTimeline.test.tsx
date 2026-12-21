import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BreakpointHitTimeline } from "./BreakpointHitTimeline";
import { breakpointApi, type BreakpointHitsResponse } from "./breakpointApi";


afterEach(() => vi.restoreAllMocks());

describe("breakpoint hit sequence alignment", () => {
  it("refreshes a sliding window without inserting a progress bar above the hit status", async () => {
    let completeRefresh!: (response: BreakpointHitsResponse) => void;
    const listHits = vi.spyOn(breakpointApi, "listHits")
      .mockResolvedValueOnce({ hits: [], truncated: false })
      .mockImplementationOnce(() => new Promise<BreakpointHitsResponse>((resolve) => {
        completeRefresh = resolve;
      }));
    const props = {
      sessionId: "session", pageStart: 10_698, pageEnd: 15_698,
      sampleCount: 28_800, currentSequence: 14_448,
      breakpoints: [{ breakpointId: "pressure", channelId: "pressure",
        operator: "GreaterThan" as const, threshold: 9200, isEnabled: true }],
      compositeBreakpoints: [],
      channels: [{ channelId: "pressure", name: "Pressure", unit: "psi" }],
      onHitClick: vi.fn(),
    };
    const { rerender } = render(<BreakpointHitTimeline {...props} />);
    await screen.findByText(/^No hits on samples/);

    // The 1 Hz playback moved the loaded window forward by one sample.
    rerender(<BreakpointHitTimeline {...props}
      pageStart={10_699} pageEnd={15_699} currentSequence={14_449} />);
    expect(screen.getByText("Scanning breakpoint hits…")).toBeVisible();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(listHits).toHaveBeenLastCalledWith("session", 10_699, 15_699);

    await act(async () => completeRefresh({ hits: [], truncated: false }));
    expect(screen.getByText(/^No hits on samples/)).toBeVisible();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("aligns hits and clips lookback shading while seeking exact samples", async () => {
    vi.spyOn(breakpointApi, "listHits").mockResolvedValue({ hits: [
      { breakpointId: "pressure", sampleSequence: 11 },
      { breakpointId: "pressure", sampleSequence: 12, windowStartSampleIndex: 10 },
    ], truncated: false });
    const onHitClick = vi.fn();
    const anchor = document.createElement("div");
    document.body.appendChild(anchor);
    render(<BreakpointHitTimeline
      sessionId="session" pageStart={10} pageEnd={13} sampleCount={13} currentSequence={11}
      breakpoints={[{ breakpointId: "pressure", channelId: "pressure", operator: "GreaterThan", threshold: 1, isEnabled: true }]}
      compositeBreakpoints={[]} channels={[{ channelId: "pressure", name: "Pressure", unit: "psi" }]}
      plotFrame={{ left: 100, width: 615, axisTop: 300, plotTop: 40, min: 10.5, max: 12 }}
      plotAnchorRef={{ current: anchor }} onHitClick={onHitClick}
    />, { container: anchor });
    const first = await within(anchor).findByRole("listitem", { name: "Pressure GreaterThan at sample 11" });
    const last = await within(anchor).findByRole("listitem", { name: "Pressure GreaterThan at sample 12" });
    expect(parseFloat(getComputedStyle(first).left)).toBeCloseTo(0.5 / 1.5 * 100);
    expect(parseFloat(getComputedStyle(last).left)).toBe(100);
    const shade = within(anchor).getByRole("list", { name: "Breakpoint hit timeline" }).querySelector<HTMLElement>('[aria-hidden="true"]');
    expect(shade).not.toBeNull();
    expect(getComputedStyle(shade!).left).toBe("0%");
    expect(getComputedStyle(shade!).width).toBe("100%");
    fireEvent.click(last);
    expect(onHitClick).toHaveBeenCalledWith(12, "pressure");
    expect(last).toHaveAttribute("aria-current", "true");
    expect(breakpointApi.listHits).toHaveBeenCalledWith("session", 10, 13);
  });
});
