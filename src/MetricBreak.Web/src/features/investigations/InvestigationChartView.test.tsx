import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../../shared/api/httpClient";
import { InvestigationChartView } from "./InvestigationChartView";

vi.mock("../../shared/api/httpClient", () => ({ apiRequest: vi.fn() }));
vi.mock("echarts-for-react", () => ({ default: ({ option }: { option: unknown }) => <pre data-testid="chart">{JSON.stringify(option)}</pre> }));

const data = { totalSamples: 3, channels: [
  { channelId: "p", name: "Pressure", unit: "bar", valueType: "Numeric", values: [1, null, 3] },
  { channelId: "r", name: "Rate", unit: null, valueType: "Numeric", values: [2, 4, 6] },
] };

beforeEach(() => vi.resetAllMocks());

describe("investigation chart view", () => {
  it("renders the selected series with full sample values and preserves gaps", async () => {
    vi.mocked(apiRequest).mockResolvedValue(data);
    const { rerender } = render(<InvestigationChartView selection={{ url: "/overview?projectId=p", channelName: "Pressure" }} />);
    expect(await screen.findByRole("heading", { name: "Pressure" })).toBeVisible();
    const single = JSON.parse(screen.getByTestId("chart").textContent ?? "{}");
    expect(single.series).toHaveLength(1);
    expect(single.series[0].data).toEqual([[0, 1], [1, null], [2, 3]]);
    rerender(<InvestigationChartView selection={{ url: "/overview?projectId=p", channelName: null }} />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "All selected channels" })).toBeVisible());
    const combined = JSON.parse(screen.getByTestId("chart").textContent ?? "{}");
    expect(combined.series.map((series: { name: string }) => series.name)).toEqual(["Pressure", "Rate"]);
    expect(apiRequest).toHaveBeenCalledWith("/overview?projectId=p&includeSamples=true", expect.anything());
  });
});
