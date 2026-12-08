import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ReplayControls } from "./ReplayControls";

function props() {
  return {
    currentSequence: 4,
    sampleCount: 20,
    busy: false,
    playbackState: "paused" as const,
    onStepForward: vi.fn(),
    onStepBackward: vi.fn(),
    onReset: vi.fn(),
    onContinue: vi.fn(),
    onPlay: vi.fn(),
    onPause: vi.fn(),
    onStop: vi.fn(),
  };
}

describe("replay controls", () => {
  it("distinguishes finding a hit from playing and stepping", async () => {
    const user = userEvent.setup();
    const actions = props();
    render(<ReplayControls {...actions} />);

    await user.click(screen.getByRole("button", { name: "Find next hit" }));
    expect(actions.onContinue).toHaveBeenCalledOnce();
    expect(actions.onPlay).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Play" }));
    expect(actions.onPlay).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Step backward" }));
    expect(actions.onStepBackward).toHaveBeenCalledOnce();
  });

  it("exposes pause while playing and disables search, and disables forward actions at the end", async () => {
    const user = userEvent.setup();
    const actions = props();
    const { rerender } = render(<ReplayControls {...actions} playbackState="playing" />);
    expect(screen.getByRole("button", { name: "Find next hit" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(actions.onPause).toHaveBeenCalledOnce();
    rerender(<ReplayControls {...actions} currentSequence={19} />);
    expect(screen.getByRole("button", { name: "Find next hit" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Step backward" })).toBeEnabled();
    rerender(<ReplayControls {...actions} busy />);
    expect(screen.getByRole("button", { name: "Find next hit" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
  });
});
