import { ThemeProvider, createTheme } from "@mui/material/styles";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { BreakpointHitPanel } from "./BreakpointHitPanel";

const theme = createTheme();

function renderPanel() {
  const handlers = {
    onGoToHit: vi.fn(),
    onBookmarkHit: vi.fn(),
    onDismiss: vi.fn(),
    onShowChannels: vi.fn(),
  };
  function panel(currentSequence: number, playing = false, busy = false, sequence = 92, hiddenChannelNames: string[] = []) {
    return (
      <ThemeProvider theme={theme}>
        <BreakpointHitPanel
          sequence={sequence}
          label="Slurry rate LessThan 50"
          currentSequence={currentSequence}
          playing={playing}
          busy={busy}
          hiddenChannelNames={hiddenChannelNames}
          {...handlers}
        >
          <button>What changed before this hit?</button>
        </BreakpointHitPanel>
      </ThemeProvider>
    );
  }

  return { ...render(panel(92)), panel, ...handlers };
}

describe("BreakpointHitPanel", () => {
  it("reveals hidden channels only on explicit request and never while playing or busy", async () => {
    const user = userEvent.setup();
    const { rerender, panel, onShowChannels } = renderPanel();
    rerender(panel(92, false, false, 92, ["Rate"]));
    expect(screen.getByText("Rate is not on chart.")).toBeVisible();
    expect(onShowChannels).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Show channel" }));
    expect(onShowChannels).toHaveBeenCalledOnce();

    rerender(panel(92, false, false, 92, ["Pressure", "Rate"]));
    expect(screen.getByText("2 related channels are not on chart.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Show related channels" })).toBeEnabled();
    rerender(panel(92, false, true, 92, ["Pressure", "Rate"]));
    expect(screen.getByRole("button", { name: "Show related channels" })).toBeDisabled();
    rerender(panel(92, true, false, 92, ["Rate"]));
    expect(screen.queryByRole("button", { name: "Show channel" })).not.toBeInTheDocument();
    rerender(panel(92));
    expect(screen.queryByRole("button", { name: "Show channel" })).not.toBeInTheDocument();
    expect(onShowChannels).toHaveBeenCalledOnce();
  });

  it("retains the hit while the cursor moves, and keeps hit-specific actions accessible", async () => {
    const user = userEvent.setup();
    const { rerender, panel, onGoToHit, onBookmarkHit } = renderPanel();

    expect(screen.getByRole("alert")).toHaveTextContent(/^Breakpoint hit at sample 92/);
    expect(screen.getByText("Step backward to inspect the lead-up.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Go to hit" })).not.toBeInTheDocument();

    rerender(panel(87));
    expect(screen.getByRole("alert")).toHaveTextContent(/^Last breakpoint hit at sample 92/);
    expect(screen.queryByText("Step backward to inspect the lead-up.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What changed before this hit?" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Go to hit" }));
    await user.click(screen.getByRole("button", { name: "Bookmark hit" }));
    expect(onGoToHit).toHaveBeenCalledOnce();
    expect(onBookmarkHit).toHaveBeenCalledOnce();

    rerender(panel(92));
    expect(screen.getByRole("alert")).toHaveTextContent(/^Breakpoint hit at sample 92/);
  });

  it("collapses during playback, restores actions on pause, and displays the next hit", () => {
    const { rerender, panel } = renderPanel();
    rerender(panel(92, true));
    expect(screen.getByRole("alert")).toHaveTextContent(/^Last breakpoint hit at sample 92/);
    for (const name of ["Go to hit", "Bookmark hit", "What changed before this hit?"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Dismiss breakpoint hit" })).toBeVisible();

    rerender(panel(94));
    expect(screen.getByRole("button", { name: "Go to hit" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Bookmark hit" })).toBeEnabled();

    rerender(panel(94, false, false, 94));
    expect(screen.getByRole("alert")).toHaveTextContent(/^Breakpoint hit at sample 94/);
  });

  it("can dismiss even while controls are busy without triggering other actions", async () => {
    const user = userEvent.setup();
    const { rerender, panel, onDismiss, onGoToHit, onBookmarkHit } = renderPanel();

    rerender(panel(87, false, true));
    expect(screen.getByRole("button", { name: "Go to hit" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Bookmark hit" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Dismiss breakpoint hit" }));
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(onGoToHit).not.toHaveBeenCalled();
    expect(onBookmarkHit).not.toHaveBeenCalled();
  });
});
