import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { InvestigationBookmarksList } from "./InvestigationBookmarksList";
import type { InvestigationBookmark } from "./investigationTypes";

const bookmark: InvestigationBookmark = {
  bookmarkId: "bookmark-1", investigationId: "investigation-1", sampleSequence: 10,
  timestampNanoseconds: 10_000_000_000, title: " Pressure rise ", annotation: "Check the lead-up",
  createdAtUtc: "2026-11-08T10:00:00Z", modifiedAtUtc: "2026-11-08T10:00:00Z",
};

function props() {
  return {
    bookmarks: [bookmark], loading: false, disabled: false, saved: true,
    timestampOrigin: "Elapsed" as const, onSeek: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(),
  };
}

describe("InvestigationBookmarksList", () => {
  it("preserves seek, edit and delete actions and annotations", async () => {
    const handlers = props();
    const user = userEvent.setup();
    render(<InvestigationBookmarksList {...handlers} />);
    expect(screen.getByText("Check the lead-up")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Pressure rise/ }));
    expect(handlers.onSeek).toHaveBeenCalledWith(10);
    await user.click(screen.getByRole("button", { name: "Edit bookmark" }));
    expect(handlers.onEdit).toHaveBeenCalledWith(bookmark);
    await user.click(screen.getByRole("button", { name: "Delete bookmark" }));
    expect(handlers.onDelete).toHaveBeenCalledWith("bookmark-1");
  });

  it("navigates duplicate timestamps by sequence and stops at the ends", async () => {
    const handlers = props();
    const user = userEvent.setup();
    const later = { ...bookmark, bookmarkId: "bookmark-2", sampleSequence: 11, title: "Second observation" };
    const { rerender } = render(<InvestigationBookmarksList {...handlers} bookmarks={[later, bookmark]} currentSequence={10} />);
    expect(screen.getByRole("button", { name: "Previous bookmark" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next bookmark" }));
    expect(handlers.onSeek).toHaveBeenLastCalledWith(11);
    rerender(<InvestigationBookmarksList {...handlers} bookmarks={[later, bookmark]} currentSequence={11} />);
    expect(screen.getByRole("button", { name: "Next bookmark" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Previous bookmark" }));
    expect(handlers.onSeek).toHaveBeenLastCalledWith(10);
  });

  it("disables all actions while busy", () => {
    render(<InvestigationBookmarksList {...props()} disabled />);
    expect(screen.getByRole("button", { name: /Pressure rise/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Edit bookmark" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete bookmark" })).toBeDisabled();
  });

  it("shows the evidence-focused empty state and loading state", () => {
    const { rerender } = render(<InvestigationBookmarksList {...props()} bookmarks={[]} saved={false} />);
    expect(screen.getByText("Bookmark an interesting sample to return to it later and preserve investigation evidence.")).toBeInTheDocument();
    rerender(<InvestigationBookmarksList {...props()} bookmarks={[]} />);
    expect(screen.getByText("Bookmark an interesting sample to return to it later and preserve investigation evidence.")).toBeInTheDocument();
    rerender(<InvestigationBookmarksList {...props()} loading />);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    expect(screen.queryByText("Pressure rise")).not.toBeInTheDocument();
  });
});
