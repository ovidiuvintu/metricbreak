import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../../shared/api/httpClient";
import { InvestigationSourceView } from "./InvestigationSourceView";

vi.mock("../../shared/api/httpClient", () => ({ apiRequest: vi.fn() }));
const data = {
  recordingId: "recording", start: 0, count: 1, totalSamples: 101,
  channels: [
    { channelId: "p", name: "Pressure", unit: "bar" },
    { channelId: "b", name: "Enabled", unit: null },
    { channelId: "m", name: "Mode", unit: null },
  ],
  samples: [{ sequence: 0, timestampNanoseconds: "0", channels: { p: 1.23456789, b: null, m: null },
    typedChannels: { b: { valueType: "Boolean", value: false }, m: { valueType: "Categorical", value: "Idle" } } }],
};
beforeEach(() => vi.resetAllMocks());

describe("investigation source spreadsheet", () => {
  it("shows all channel types as read-only cells and pages through the recording", async () => {
    vi.mocked(apiRequest).mockResolvedValue(data);
    const user = userEvent.setup();
    render(<InvestigationSourceView investigationId="i" projectId="p" recordingName="source.csv" />);
    const table = await screen.findByRole("table", { name: "Source recording data" });
    expect(screen.getByText("source.csv · Read only")).toBeVisible();
    expect(within(table).getByRole("columnheader", { name: "Pressure (bar)" })).toBeVisible();
    for (const value of ["1.23456789", "false", "Idle", "1970-01-01T00:00:00.000Z"])
      expect(within(table).getByRole("cell", { name: value })).toBeVisible();
    expect(table.querySelector("input, textarea, [contenteditable=true]")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Go to next page" }));
    await waitFor(() => {
      expect(apiRequest).toHaveBeenLastCalledWith(expect.any(String), expect.anything());
      const url = new URL(vi.mocked(apiRequest).mock.lastCall![0], "http://localhost");
      expect(url.pathname).toBe("/api/investigations/i/samples");
      expect([...url.searchParams.entries()].sort()).toEqual([["count", "100"], ["projectId", "p"], ["start", "100"]]);
    });
  });

  it("loads a project-free source recording without a project query", async () => {
    vi.mocked(apiRequest).mockResolvedValue(data);
    render(<InvestigationSourceView investigationId="i" projectId="" recordingName="source.csv" />);
    expect(await screen.findByRole("table")).toBeVisible();
    const url = new URL(vi.mocked(apiRequest).mock.lastCall![0], "http://localhost");
    expect(url.pathname).toBe("/api/investigations/i/samples");
    expect(url.searchParams.get("projectId")).toBeNull();
  });

  it("reports load failures and retries", async () => {
    vi.mocked(apiRequest).mockRejectedValueOnce(new Error("Archive missing")).mockResolvedValueOnce(data);
    render(<InvestigationSourceView investigationId="i" projectId="p" recordingName="source.csv" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Archive missing");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("table")).toBeVisible();
  });

  it("ignores a late response from a previous investigation", async () => {
    let resolveOld!: (value: typeof data) => void;
    vi.mocked(apiRequest).mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockRejectedValueOnce(new Error("Current recording unavailable"));
    const { rerender } = render(<InvestigationSourceView investigationId="old" projectId="p" recordingName="old.csv" />);
    rerender(<InvestigationSourceView investigationId="new" projectId="p" recordingName="new.csv" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Current recording unavailable");
    await act(async () => resolveOld(data));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
