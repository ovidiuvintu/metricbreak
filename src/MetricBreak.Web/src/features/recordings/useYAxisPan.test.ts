import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PointerEvent, MouseEvent } from "react";
import type { EChartsType } from "echarts/core";
import { useYAxisPan } from "./useYAxisPan";

function createFixture() {
  const surface = document.createElement("div");
  const chartDom = document.createElement("div");
  surface.appendChild(chartDom);
  let captured: number | null = null;
  surface.setPointerCapture = vi.fn((id: number) => { captured = id; });
  surface.hasPointerCapture = vi.fn((id: number) => captured === id);
  surface.releasePointerCapture = vi.fn(() => { captured = null; });
  const chart = {
    getWidth: () => 800, getDom: () => chartDom, isDisposed: () => false,
    getModel: () => ({
      getComponent: () => ({
        coordinateSystem: { getRect: () => ({ x: 80, y: 40, width: 640, height: 200 }) },
      }),
    }),
    convertFromPixel: ({ yAxisIndex }: { yAxisIndex: number }, y: number) =>
      yAxisIndex === 0 ? 260 - y : 1000 - y,
  } as unknown as EChartsType;
  const input = {
    chart, scope: "scope", axisKeys: ["left", "right"], stackedByUnit: false,
    enabled: true, isOtherDragActive: () => false, onPanStart: vi.fn(), onPanEnd: vi.fn(), onPan: vi.fn(),
  };
  const event = (clientX: number, clientY: number, overrides = {}) => ({
    currentTarget: surface, target: chartDom, pointerId: 42, pointerType: "mouse",
    button: 0, buttons: 0, clientX, clientY, shiftKey: false,
    stopPropagation: vi.fn(), preventDefault: vi.fn(), ...overrides,
  }) as unknown as PointerEvent<HTMLDivElement>;
  return { input, surface, event };
}

describe("Y-axis dragging", () => {
  it("shows a resize cursor on the axis, captures a drag, and commits only the chosen axis", () => {
    const { input, surface, event } = createFixture();
    const { result } = renderHook(() => useYAxisPan(input));
    act(() => result.current.onPointerMoveCapture(event(40, 140)));
    expect(surface.dataset.yPanCursor).toBe("true");
    const down = event(40, 140, { buttons: 1 });
    act(() => result.current.onPointerDownCapture(down));
    expect(surface.setPointerCapture).toHaveBeenCalledWith(42);
    expect(down.stopPropagation).toHaveBeenCalled();
    expect(down.preventDefault).toHaveBeenCalled();
    expect(input.onPanStart).toHaveBeenCalledTimes(1);
    // End inside the plot instead of over the axis.
    const up = event(500, 190);
    act(() => result.current.onPointerUpCapture(up));
    expect(input.onPan).toHaveBeenCalledExactlyOnceWith("scope", "left", { min: 70, max: 270 });
    expect(up.stopPropagation).toHaveBeenCalled();
    expect(surface.releasePointerCapture).toHaveBeenCalledWith(42);
    expect(input.onPanEnd).toHaveBeenCalledTimes(1);
    expect(result.current.activeRef.current).toBeNull();
    expect(surface.dataset.yPanCursor).toBeUndefined();
    const click = event(500, 190) as unknown as MouseEvent<HTMLDivElement>;
    act(() => result.current.onClickCapture(click));
    expect(click.stopPropagation).toHaveBeenCalled();
    const next = event(400, 140);
    act(() => result.current.onPointerDownCapture(next));
    expect(next.stopPropagation).not.toHaveBeenCalled();
  });

  it("does not seek, pan, or freeze an automatic scale when clicking without dragging", () => {
    const { input, event } = createFixture();
    const { result } = renderHook(() => useYAxisPan(input));
    act(() => result.current.onPointerDownCapture(event(760, 140)));
    act(() => result.current.onPointerUpCapture(event(760, 140)));
    expect(input.onPan).not.toHaveBeenCalled();
    act(() => result.current.onPointerDownCapture(event(400, 140)));
    expect(result.current.activeRef.current).toBeNull();
  });

  it("coalesces moves and ignores stale frames after the axes change", () => {
    const { input, event, surface } = createFixture();
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => {
      frames.push(callback);
      return frames.length;
    });
    const cancel = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    try {
      const { result, rerender } = renderHook(useYAxisPan, { initialProps: input });
      act(() => result.current.onPointerDownCapture(event(760, 140)));
      act(() => result.current.onPointerMoveCapture(event(760, 160, { buttons: 1 })));
      act(() => result.current.onPointerMoveCapture(event(760, 180, { buttons: 1 })));
      expect(frames).toHaveLength(1);
      act(() => frames[0](0));
      expect(input.onPan).toHaveBeenCalledExactlyOnceWith("scope", "right", { min: 800, max: 1000 });
      act(() => result.current.onPointerMoveCapture(event(760, 200, { buttons: 1 })));
      rerender({ ...input, scope: "new" });
      expect(result.current.activeRef.current).toBeNull();
      expect(surface.releasePointerCapture).toHaveBeenCalledWith(42);
      expect(input.onPanEnd).toHaveBeenCalledTimes(1);
      expect(cancel).toHaveBeenCalled();
      act(() => frames[1](0));
      expect(input.onPan).toHaveBeenCalledTimes(1);
    } finally {
      raf.mockRestore();
      cancel.mockRestore();
    }
  });
});
