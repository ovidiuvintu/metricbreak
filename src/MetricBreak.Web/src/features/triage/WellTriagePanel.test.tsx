import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordingCatalogApi, type RecordingCatalogItem } from "../recordings/recordingCatalogApi";
import { WellTriagePanel, type WellTriageCache } from "./WellTriagePanel";
import { triageApi, type TriageFile } from "./triageApi";

const treatments = Array.from({ length: 40 }, (_, i): RecordingCatalogItem => ({
  recordingId: `id-${i}`, name: `Treatment ${i + 1}`, sourceName: `treatment-${i + 1}.csv`,
  sourceContentHash: `hash-${i}`, sourceSizeInBytes: 250, sampleCount: 3, importedAtUtc: "2026-12-24T00:00:00Z",
}));
function result(index: number): TriageFile {
  return {
    fileName: treatments[index].sourceName, filePath: treatments[index].sourceName, sizeInBytes: 250,
    lastWriteTimeUtc: null, status: "Scanned", error: null, sampleCount: 3,
    startTimestampNanoseconds: 0, endTimestampNanoseconds: 120_000_000_000,
    timestampStart: null, timestampEnd: null, timestampOrigin: "Elapsed", channels: [],
    timestampQuality: null, missingData: null, importIssues: [],
    ruleResults: [
      { ruleIndex: 0, summary: "Missing rows", status: index === 7 ? "Matched" : index === 8 ? "NotApplicable" : "Unmatched",
        matchCount: index === 7 ? 1 : 0, firstSampleSequence: index === 7 ? 2 : null, firstTimestamp: null,
        detail: index === 8 ? "Unknown cadence" : null },
      { ruleIndex: 1, summary: "Duplicates", status: "Unmatched", matchCount: 0, firstSampleSequence: null, firstTimestamp: null, detail: null },
    ], matchedRuleCount: index === 7 ? 1 : 0, firstRuleSampleSequence: index === 7 ? 2 : null, firstRuleTimestamp: null,
  };
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("WellTriagePanel", () => {
  it("scans all forty archived treatments sequentially, preserves IDs, and opens the exact evidence", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: treatments });
    let concurrent = 0;
    let maxConcurrent = 0;
    const scan = vi.spyOn(triageApi, "scanProjectRecording").mockImplementation(async (_well, id) => {
      maxConcurrent = Math.max(maxConcurrent, ++concurrent);
      await Promise.resolve();
      concurrent--;
      if (id === "id-9") throw new Error("Archive missing");
      return result(Number(id.slice(3)));
    });
    const open = vi.spyOn(recordingCatalogApi, "open").mockResolvedValue({
      sessionId: "replay", recordingId: "id-7", recordingName: "Treatment 8", sampleCount: 3, status: "Ready",
    });
    const onOpened = vi.fn();
    const onCache = vi.fn();
    const view = render(<WellTriagePanel projectId="well-a" cache={null} onCache={onCache} onOpened={onOpened} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Scan well" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await screen.findByText("40/40 processed");
    expect(scan).toHaveBeenCalledTimes(40);
    expect(maxConcurrent).toBe(1);
    expect(scan.mock.calls.every(call => call[0] === "well-a")).toBe(true);
    expect(screen.getByText("1 review")).toBeInTheDocument();
    expect(screen.getByText("37 no findings")).toBeInTheDocument();
    expect(screen.getByText("2 incomplete or failed")).toBeInTheDocument();
    const row = screen.getByRole("button", { name: "Treatment 8" }).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "Missing rows · 1 match" }));
    await waitFor(() => expect(onOpened).toHaveBeenCalledWith(expect.objectContaining({ recordingId: "id-7" }), 2));
    expect(open).toHaveBeenCalledWith("id-7", "well-a");

    const cache = onCache.mock.calls.at(-1)?.[0] as WellTriageCache;
    expect(cache.rows).toHaveLength(40);
    view.unmount();
    render(<WellTriagePanel projectId="well-a" cache={cache} onCache={onCache} onOpened={onOpened} />);
    await screen.findByText("40/40 processed");
    expect(scan).toHaveBeenCalledTimes(40);
  }, 30_000);

  it("scans only enabled rules, marks old results stale, and retains disabled rules in the scan cache", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: treatments.slice(0, 1) });
    const scan = vi.spyOn(triageApi, "scanProjectRecording").mockImplementation(async (_well, _id, rules) => ({
      ...result(0),
      ruleResults: rules.map((rule, ruleIndex) => ({
        ruleIndex, summary: rule.kind, status: "Unmatched", matchCount: 0,
        firstSampleSequence: null, firstTimestamp: null, detail: null,
      })),
    }));
    const onCache = vi.fn();
    const view = render(<WellTriagePanel projectId="well-a" cache={null} onCache={onCache} onOpened={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Scan well" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await screen.findByText("1/1 processed");
    fireEvent.click(screen.getByRole("button", { name: /QA\/QC rules/ }));
    fireEvent.click(screen.getByRole("switch", { name: /Enable rule 1:/ }));
    expect(screen.getByText(/Rules have changed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(2));
    expect(scan.mock.calls[1][2]).toEqual([{ kind: "DuplicateTimestamps", sampleCount: 1 }]);
    await waitFor(() => expect(screen.getByRole("switch", { name: /Enable rule 2:/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("switch", { name: /Enable rule 2:/ }));
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(3));
    expect(scan.mock.calls[2][2]).toEqual([]);
    await screen.findByText("Metadata only");
    expect(screen.getByText("0 no findings")).toBeInTheDocument();
    const cache = onCache.mock.calls.at(-1)?.[0] as WellTriageCache;
    expect(cache.rules.map(rule => rule.enabled)).toEqual([false, false]);
    view.unmount();
    render(<WellTriagePanel projectId="well-a" cache={cache} onCache={onCache} onOpened={vi.fn()} />);
    await screen.findByText("Metadata only");
    fireEvent.click(screen.getByRole("button", { name: /QA\/QC rules/ }));
    expect(screen.getByRole("switch", { name: /Enable rule 1:/ })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: /Enable rule 2:/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("switch", { name: /Enable rule 1:/ }));
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(4));
    expect(scan.mock.calls[3][2]).toEqual([{ kind: "MissingRows", sampleCount: 1 }]);
  });

  it("cancels a scan without marking missing results as clean", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: treatments.slice(0, 2) });
    const scan = vi.spyOn(triageApi, "scanProjectRecording").mockImplementation((_well, _id, _rules, signal) =>
      new Promise<TriageFile>((_resolve, reject) => signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true })));
    render(<WellTriagePanel projectId="well-a" cache={null} onCache={vi.fn()} onOpened={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Scan well" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Cancel scan" }));
    await screen.findByText(/Partial scan/);
    expect(screen.getByText("0/2 processed")).toBeInTheDocument();
    expect(screen.getAllByText("Not scanned")).toHaveLength(2);
    expect(screen.getByText("0 no findings")).toBeInTheDocument();
    expect(scan).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("shows QA/QC rules as soon as an archived treatment is available, without requiring a scan", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: treatments.slice(0, 1) });
    const scan = vi.spyOn(triageApi, "scanProjectRecording");
    render(<WellTriagePanel projectId="well-a" cache={null} onCache={vi.fn()} onOpened={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /QA\/QC rules/ }));
    expect(screen.getByRole("switch", { name: /Enable rule 1:/ })).toBeEnabled();
    expect(scan).not.toHaveBeenCalled();
  });

  it("offers bulk treatment import when the well catalog is empty", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: [] });
    const onBulkImport = vi.fn();
    render(<WellTriagePanel projectId="well-a" cache={null} onCache={vi.fn()} onOpened={vi.fn()} onBulkImport={onBulkImport} />);
    await screen.findByText(/Import a folder of treatment CSVs/);
    expect(screen.queryByRole("button", { name: /QA\/QC rules/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Import treatments" })[0]);
    expect(onBulkImport).toHaveBeenCalledOnce();
  });
});

