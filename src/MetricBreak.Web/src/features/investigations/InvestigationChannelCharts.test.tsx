import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "@mui/material/styles";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../../shared/api/httpClient";
import { createMetricBreakTheme } from "../../theme/theme";
import { InvestigationChannelCharts } from "./InvestigationChannelCharts";

vi.mock("../../shared/api/httpClient", () => ({ apiRequest: vi.fn() }));

const overview = {
  totalSamples: 6001,
  channels: [
    { channelId: "pressure", name: "Pressure", unit: "bar", valueType: "Numeric", buckets: [
      { minimum: 1, maximum: 3, hasMissing: false },
      { minimum: 4, maximum: 8, hasMissing: true },
      { minimum: 2, maximum: 2, hasMissing: false },
    ] },
    { channelId: "mode", name: "Mode", unit: null, valueType: "Categorical", buckets: [] },
  ],
};

beforeEach(() => vi.resetAllMocks());

describe("investigation channel previews", () => {
  it("lists one chart per selected channel without a combined chart", async () => {
    vi.mocked(apiRequest).mockResolvedValue(overview);
    const onSelect = vi.fn();
    render(<InvestigationChannelCharts sessionId="session" selectedChannelIds={["pressure", "mode"]} disabled={false} onSelect={onSelect} />);
    await userEvent.click(screen.getByRole("button", { name: "Charts" }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Pressure (bar)" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Mode" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "All selected channels" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Charts" }).parentElement).toHaveStyle({ paddingLeft: "32px" });
    for (const name of ["Pressure (bar)", "Mode"]) {
      const channel = screen.getByRole("button", { name });
      expect(channel.parentElement).toHaveStyle({ paddingLeft: "48px" });
      expect(within(channel).getByTestId("ShowChartIcon")).toHaveAttribute("aria-hidden", "true");
    }
    await userEvent.click(screen.getByRole("button", { name: "Pressure (bar)" }));
    expect(onSelect).toHaveBeenLastCalledWith({ url: "/api/sessions/session/channel-overview?channelIds=pressure%2Cmode", channelId: "pressure", channelName: "Pressure" });
  });

  it("passes a stable saved-channel identity and highlights it after IDs are regenerated", async () => {
    const onSelect = vi.fn();
    vi.mocked(apiRequest).mockResolvedValueOnce(overview).mockResolvedValueOnce({
      ...overview, channels: overview.channels.map(channel => ({ ...channel, channelId: `new-${channel.channelId}` })),
    });
    const props = { investigationId: "saved", projectId: "project", disabled: false, onSelect };
    const { rerender } = render(<InvestigationChannelCharts key="before" {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Charts" }));
    await userEvent.click(await screen.findByRole("button", { name: "Pressure (bar)" }));
    const selection = {
      url: "/api/investigations/saved/channel-overview?projectId=project",
      channelId: "pressure", channelName: "Pressure",
      savedChannel: { name: "Pressure", unit: "bar", valueType: "Numeric" },
    };
    expect(onSelect).toHaveBeenLastCalledWith(selection);
    rerender(<InvestigationChannelCharts key="after" {...props} activeChartSelection={selection} />);
    await userEvent.click(screen.getByRole("button", { name: "Charts" }));
    expect(await screen.findByRole("button", { name: "Pressure (bar)" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "Mode" })).not.toHaveAttribute("aria-current");
  });

  it.each(["light", "dark"] as const)("uses electric cyan for selected chart underlines in %s mode", async (mode) => {
    vi.mocked(apiRequest).mockResolvedValue(overview);
    const theme = createMetricBreakTheme(mode);
    render(<ThemeProvider theme={theme}><InvestigationChannelCharts sessionId="session" disabled={false} onSelect={vi.fn()} /></ThemeProvider>);

    await userEvent.click(screen.getByRole("button", { name: "Charts" }));

    const channel = screen.getByRole("button", { name: "Pressure (bar)" });
    await userEvent.click(channel);
    expect(channel).toHaveStyle({ borderBottomColor: "#38BDF8", borderBottomWidth: "2px" });
  });

  it("ignores a late response from a previous investigation and shows errors", async () => {
    let resolveOld!: (value: typeof overview) => void;
    vi.mocked(apiRequest).mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockRejectedValueOnce(new Error("Recording archive is missing."));
    const { rerender } = render(<InvestigationChannelCharts investigationId="old" projectId="project" disabled={false} onSelect={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Charts" }));
    rerender(<InvestigationChannelCharts investigationId="new" projectId="project" disabled={false} onSelect={vi.fn()} />);
    expect(await screen.findByText("Recording archive is missing.")).toBeVisible();
    await act(async () => resolveOld(overview));
    expect(screen.queryByRole("button", { name: "Pressure (bar)" })).not.toBeInTheDocument();
    expect(apiRequest).toHaveBeenLastCalledWith("/api/investigations/new/channel-overview?projectId=project", expect.anything());
  });
});
