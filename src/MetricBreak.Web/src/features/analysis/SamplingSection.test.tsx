import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SamplingSection } from "./SamplingSection";
import type { SamplingHealth } from "./analysisTypes";

const sampling: SamplingHealth = {
  sampleCount: 6, startTimestampNanoseconds: "0", endTimestampNanoseconds: "5000000000",
  positiveIntervalCount: 4, intervalMinimumNanoseconds: "1000000000", intervalMedianNanoseconds: "1000000000",
  intervalMaximumNanoseconds: "2000000000", intervalModeNanoseconds: "1000000000", intervalModeCount: 3,
  cadenceSource: "declared", cadenceNanoseconds: "1000000000",
  duplicateGroupCount: 1, duplicateSampleCount: 2, duplicates: [{ timestampNanoseconds: "1000000000", sequences: [1, 2] }],
  gapCount: 1, missingTimestampCount: 1, gaps: [{ beforeSequence: 3, afterSequence: 4, intervalNanoseconds: "2000000000", missingTimestamps: 1 }],
  missingChannels: [{ channelId: "pressure", name: "Pressure", unit: "psi", missingCount: 1, firstSequence: 5 }], channelCount: 2,
};

function props() {
  return {
    sampling, origin: "Elapsed" as const, cadenceInput: "1", cadenceUnit: "s" as const, loading: false,
    onCadenceInput: vi.fn(), onCadenceUnit: vi.fn(), onApplyCadence: vi.fn(), onClearCadence: vi.fn(), onInspectSample: vi.fn(),
  };
}

describe("SamplingSection", () => {
  it("renders data health and seeks duplicate, missing and gap samples", async () => {
    const handlers = props();
    const user = userEvent.setup();
    render(<SamplingSection {...handlers} />);
    expect(screen.getByText("Pressure (psi)")).toBeInTheDocument();
    expect(screen.getByText(/Declared cadence: 1 s/)).toBeInTheDocument();
    for (const sequence of [1, 2, 3, 4, 5]) {
      await user.click(screen.getByRole("button", { name: `#${sequence}` }));
      expect(handlers.onInspectSample).toHaveBeenLastCalledWith(sequence);
    }
  });

  it("preserves cadence inputs and disables mutation actions during loading", async () => {
    const handlers = props();
    const user = userEvent.setup();
    const { rerender } = render(<SamplingSection {...handlers} />);
    await user.type(screen.getByRole("textbox", { name: "Expected interval" }), "2");
    expect(handlers.onCadenceInput).toHaveBeenCalledWith("12");
    await user.click(screen.getByRole("button", { name: "Declare" }));
    expect(handlers.onApplyCadence).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Clear declared interval" }));
    expect(handlers.onClearCadence).toHaveBeenCalledOnce();
    rerender(<SamplingSection {...handlers} loading />);
    expect(screen.getByRole("button", { name: "Declare" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear declared interval" })).toBeDisabled();
  });
});
