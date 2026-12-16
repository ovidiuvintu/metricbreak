import { useEffect, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RecordingInspector, type InspectorTab } from "./RecordingInspector";
import { RecordingWorkspace } from "./RecordingWorkspace";

function WorkingSurface({ mounted }: { mounted: () => void }) {
  const [tab, setTab] = useState<InspectorTab>(4);
  const [filter, setFilter] = useState("Pressure");
  useEffect(mounted, [mounted]);
  return <RecordingInspector activeTab={tab} onTabChange={setTab}
    channels={<div>Channel selection</div>} breakpoints={<div>Breakpoint collection</div>}
    values={<div>Sample values</div>} timeline={<div>Timeline events</div>}
    anomalies={<><input aria-label="Finding filter" value={filter} onChange={event => setFilter(event.target.value)} />
      <details><summary>Finding details</summary>Statistical evidence</details></>} />;
}

describe("debugger working surface", () => {
  it("uses the wider default while retaining resizing, reset and collapse behavior", async () => {
    const user = userEvent.setup();
    render(<RecordingWorkspace toolbar={<div>Toolbar</div>} chart={<div>Recording chart</div>}
      channels={<div>Channel selection</div>} />);
    const inspector = screen.getByRole("complementary");
    const splitter = screen.getByRole("separator", { name: "Resize chart and inspector" });
    const workspace = splitter.parentElement;
    if (!workspace) throw new Error("Workspace container not found");
    vi.spyOn(workspace, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 600));
    expect(inspector).toHaveStyle({ width: "420px" });
    splitter.focus();
    await user.keyboard("{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}");
    expect(inspector).toHaveStyle({ width: "320px" });
    await user.keyboard("{Home}");
    expect(inspector).toHaveStyle({ width: "420px" });
    await user.keyboard("{ArrowLeft}");
    expect(inspector).toHaveStyle({ width: "430px" });
    await user.click(screen.getByRole("button", { name: "Collapse inspector" }));
    expect(inspector).toHaveStyle({ width: "48px" });
    await user.click(screen.getByRole("button", { name: "Expand inspector" }));
    expect(inspector).toHaveStyle({ width: "430px" });
    fireEvent.doubleClick(screen.getByRole("separator", { name: "Resize chart and inspector" }));
    expect(inspector).toHaveStyle({ width: "420px" });
  });

  it("preserves inspector state and chart mounting through collapse and restoration", async () => {
    const user = userEvent.setup();
    const mounted = vi.fn();
    const chartMounted = vi.fn();
    function Chart() { useEffect(chartMounted, []); return <div>Recording chart</div>; }
    render(<RecordingWorkspace toolbar={<div>Toolbar</div>} chart={<Chart />}
      channels={<WorkingSurface mounted={mounted} />} />);
    await user.clear(screen.getByRole("textbox", { name: "Finding filter" }));
    await user.type(screen.getByRole("textbox", { name: "Finding filter" }), "Flow");
    await user.click(screen.getByText("Finding details"));
    await user.click(screen.getByRole("button", { name: "Collapse inspector" }));
    expect(screen.queryByRole("textbox", { name: "Finding filter" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Expand inspector" }));
    expect(screen.getByRole("textbox", { name: "Finding filter" })).toHaveValue("Flow");
    expect(screen.getByText("Finding details").closest("details")).toHaveAttribute("open");
    expect(mounted).toHaveBeenCalledOnce();
    expect(chartMounted).toHaveBeenCalledOnce();
  });

  it("links keyboard-accessible tabs to preserved inspector panels", async () => {
    const user = userEvent.setup();
    render(<WorkingSurface mounted={vi.fn()} />);
    const anomalies = screen.getByRole("tab", { name: "Anomalies" });
    expect(screen.getByRole("tabpanel", { name: "Anomalies" })).toHaveAttribute("id", anomalies.getAttribute("aria-controls"));
    await user.click(screen.getByRole("tab", { name: "Channels" }));
    expect(screen.getByRole("tabpanel", { name: "Channels" })).toHaveTextContent("Channel selection");
    await user.keyboard("{End}{Enter}");
    expect(screen.getByRole("tabpanel", { name: "Anomalies" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Finding filter" })).toHaveValue("Pressure");
  });
});
