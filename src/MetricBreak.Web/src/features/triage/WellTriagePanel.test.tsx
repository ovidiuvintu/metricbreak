import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordingCatalogApi, type RecordingCatalogItem } from "../recordings/recordingCatalogApi";
import { WellTriagePanel, type WellTriageCache } from "./WellTriagePanel";
import { triageApi, type TriageChannelSchema, type TriageFile } from "./triageApi";
import { createDefaultTriageRules, createRuleDraft } from "./triageRules";
import { saveChannelMappings } from "./wellRuleChannelMapping";
import { createFracQaQcProfile } from "./fracQaQcProfile";

const falconChannels: TriageChannelSchema[] = [
  ["Treating_Pressure_psi", "psi"], ["Slurry_Rate_bpm", "bbl/min"], ["Wellhead_Pressure_psi", "psi"],
  ["Friction_Reducer_gpt", "gpt"], ["Dry_Gel_Additive_lb_min", "lbs/min"], ["Proppant_Conc_ppg", "ppg"],
  ["Biocide_gpt", "gpt"], ["Suction_Pressure_psi", "psi"], ["Scale_Inhibitor_gpt", "gpt"],
].map(([name, unit]) => ({ name, unit, valueType: "Numeric" }));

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
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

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

  it("exports all treatment IDs from one scan batch, independent of the no-findings filter", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: treatments.slice(0, 2) });
    const scan = vi.spyOn(triageApi, "scanProjectRecording").mockImplementation(async (_well, id) => ({
      ...result(Number(id.slice(3))), auditReceiptId: `receipt-${id}`,
    }));
    const download = vi.spyOn(triageApi, "downloadWellAuditReport").mockResolvedValue();
    render(<WellTriagePanel projectId="well-a" cache={null} onCache={vi.fn()} onOpened={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Scan well" })).toBeEnabled());
    expect(screen.getByRole("button", { name: "Export QA/QC report" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Export QA/QC report" })).toBeEnabled());
    const batchId = scan.mock.calls[0][4];
    expect(batchId).toBeTruthy();
    expect(scan.mock.calls[1][4]).toBe(batchId);
    fireEvent.click(screen.getByRole("button", { name: "Hide no findings" }));
    fireEvent.click(screen.getByRole("button", { name: "Export QA/QC report" }));
    await waitFor(() => expect(download).toHaveBeenCalledWith("well-a", batchId, ["receipt-id-0", "receipt-id-1"], ["id-0", "id-1"]));
    await waitFor(() => expect(screen.getByRole("button", { name: "Export QA/QC report" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /QA\/QC rules/ }));
    fireEvent.click(screen.getByRole("switch", { name: /Enable rule 1:/ }));
    expect(screen.getByRole("button", { name: "Export QA/QC report" })).toBeDisabled();
  });

  it("retains changed rule drafts across navigation without relabeling saved report receipts", async () => {
    const recordings = treatments.slice(0, 1);
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings });
    const scan = vi.spyOn(triageApi, "scanProjectRecording");
    const original: WellTriageCache = {
      projectId: "well-a", catalogKey: JSON.stringify(recordings.map(r => [r.recordingId, r.sourceContentHash, r.sourceSizeInBytes]).sort()),
      rules: createDefaultTriageRules(), rows: [{ recordingId: "id-0", file: { ...result(0), auditReceiptId: "receipt" } }],
      scannedAt: "2026-12-31T15:00:00Z", auditBatchId: "batch", channelMappings: [],
    };
    const onCache = vi.fn();
    const view = render(<WellTriagePanel projectId="well-a" cache={original} onCache={onCache} onOpened={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Export QA/QC report" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /QA\/QC rules/ }));
    fireEvent.click(screen.getByRole("switch", { name: /Enable rule 1:/ }));
    const edited = onCache.mock.calls.at(-1)?.[0] as WellTriageCache;
    expect(edited.rules).toEqual(original.rules);
    expect(edited.draftRules?.[0].enabled).toBe(false);
    expect(edited.auditBatchId).toBe("batch");
    expect(edited.rows).toEqual(original.rows);
    view.unmount();
    render(<WellTriagePanel projectId="well-a" cache={edited} onCache={onCache} onOpened={vi.fn()} />);
    await screen.findByText(/Rules have changed/);
    expect(screen.getByRole("button", { name: "Export QA/QC report" })).toBeDisabled();
    expect(scan).not.toHaveBeenCalled();
  });

  it("opens each individual match with its own sequence and confirmed channel alias", async () => {
    const archived = { ...treatments[0], sampleCount: 10800 };
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: [archived] });
    vi.spyOn(recordingCatalogApi, "open").mockResolvedValue({
      sessionId: "replay", recordingId: archived.recordingId, recordingName: archived.name, sampleCount: 10800, status: "Ready",
    });
    const channelMappings = [{ requested: "Friction_Reducer", channel: { name: "Friction_Reducer_gpt", unit: "gpt", valueType: "Numeric" } }];
    saveChannelMappings("well-a", channelMappings);
    const rules = [
      { ...createDefaultTriageRules()[0], enabled: false },
      { ...createRuleDraft(), name: "Friction reducer", channelName: "Friction_Reducer", threshold: "1" },
      { ...createRuleDraft(), name: "Dry additive", channelName: "Dry_Gel_Additive_lb_min", threshold: "5" },
    ];
    const file = { ...result(0), sampleCount: 10800, matchedRuleCount: 2, ruleResults: [
      { ruleIndex: 0, name: "Friction reducer", summary: "Friction_Reducer_gpt > 1", status: "Matched", matchCount: 1,
        firstSampleSequence: 5949, firstTimestamp: null, detail: null },
      { ruleIndex: 1, name: "Dry additive", summary: "Dry_Gel_Additive_lb_min > 5", status: "Matched", matchCount: 1,
        firstSampleSequence: 10001, firstTimestamp: null, detail: null },
    ] };
    const cache: WellTriageCache = {
      projectId: "well-a", catalogKey: JSON.stringify([[archived.recordingId, archived.sourceContentHash, archived.sourceSizeInBytes]]),
      rules, channelMappings, rows: [{ recordingId: archived.recordingId, file }], scannedAt: "2026-12-31T15:00:00Z",
    };
    const onOpened = vi.fn();
    render(<WellTriagePanel projectId="well-a" cache={cache} onCache={vi.fn()} onOpened={onOpened} />);
    fireEvent.click(await screen.findByRole("button", { name: "Friction reducer · 1 match" }));
    await waitFor(() => expect(onOpened).toHaveBeenNthCalledWith(1, expect.objectContaining({ recordingId: archived.recordingId }), 5949, "Friction_Reducer_gpt"));
    const second = screen.getByRole("button", { name: "Dry additive · 1 match" });
    await waitFor(() => expect(second).toBeEnabled());
    fireEvent.click(second);
    await waitFor(() => expect(onOpened).toHaveBeenNthCalledWith(2, expect.objectContaining({ recordingId: archived.recordingId }), 10001, "Dry_Gel_Additive_lb_min"));
  });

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

  it("renders the scanned rule name and technical evidence, and adds the Falcon profile in one action", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: treatments.slice(0, 1) });
    vi.spyOn(triageApi, "getProjectRecordingChannels").mockResolvedValue(falconChannels);
    const scan = vi.spyOn(triageApi, "scanProjectRecording").mockImplementation(async (_well, _id, rules) => ({
      ...result(0), matchedRuleCount: 1,
      ruleResults: rules.map((rule, ruleIndex) => ({
        ruleIndex, name: rule.name, summary: ruleIndex === 2 ? "Slurry_Rate_bpm rate of change < -0.7/s" : rule.kind,
        status: ruleIndex === 2 ? "Matched" : "Unmatched", matchCount: ruleIndex === 2 ? 1 : 0,
        firstSampleSequence: ruleIndex === 2 ? 2 : null, firstTimestamp: null, detail: null,
      })),
    }));
    render(<WellTriagePanel projectId="well-a" cache={null} onCache={vi.fn()} onOpened={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /QA\/QC rules/ }));
    fireEvent.click(screen.getByRole("button", { name: "Rule library" }));
    fireEvent.click(screen.getByRole("tab", { name: "Demonstration profiles" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Falcon 61H — Demonstration QA/QC profile" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: "QA/QC rules (12/12 enabled)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await screen.findByRole("button", { name: "Pump interruption · 1 match" });
    expect(screen.getByText("Slurry_Rate_bpm rate of change < -0.7/s")).toBeInTheDocument();
    expect(scan.mock.calls[0][2]).toHaveLength(12);
    expect(scan.mock.calls[0][2][2]).toMatchObject({ name: "Pump interruption", threshold: -0.7 });
  });

  it("preflights generic rules once, confirms both Falcon aliases, maps gates and reuses confirmations across remounts", async () => {
    const recordings = treatments.slice(0, 2);
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings });
    const channels = vi.spyOn(triageApi, "getProjectRecordingChannels").mockResolvedValue(falconChannels);
    const scan = vi.spyOn(triageApi, "scanProjectRecording").mockImplementation(async (_well, id) => result(Number(id.slice(3))));
    const onCache = vi.fn();
    const cache: WellTriageCache = {
      projectId: "well-a", catalogKey: JSON.stringify(recordings.map(r => [r.recordingId, r.sourceContentHash, r.sourceSizeInBytes]).sort()),
      rules: [...createDefaultTriageRules(), ...createFracQaQcProfile()],
      rows: recordings.map((r, i) => ({ recordingId: r.recordingId, file: result(i) })),
      scannedAt: "2026-12-31T15:00:00Z",
    };
    const view = render(<WellTriagePanel projectId="well-a" cache={cache} onCache={onCache} onOpened={vi.fn()} />);
    await screen.findByText("2/2 processed");
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    let dialog = await screen.findByRole("dialog", { name: "Rule channel mappings" });
    expect(channels).toHaveBeenCalledTimes(2);
    expect(scan).not.toHaveBeenCalled();
    expect(onCache).not.toHaveBeenCalled();
    expect(within(dialog).getAllByText("Suggested — confirm")).toHaveLength(2);
    expect(within(dialog).getByRole("combobox", { name: "Map Treating_Pressure" })).toHaveTextContent("Treating_Pressure_psi");
    expect(within(dialog).getByRole("combobox", { name: "Map Slurry_Rate" })).toHaveTextContent("Slurry_Rate_bpm");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("2/2 processed")).toBeInTheDocument();
    expect(screen.getByText("2 rule channels need a confirmed compatible mapping before scanning.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review mappings" }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm mappings" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Channel mappings (2/2 ready)" })).toBeInTheDocument();
    expect(screen.getByText(/Rules have changed/)).toBeInTheDocument();
    expect(scan).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Scan well" })).toBeEnabled());
    expect(channels).toHaveBeenCalledTimes(2);
    const effective = scan.mock.calls[0][2];
    expect(effective.slice(2).map(rule => rule.channelName)).toEqual([
      "Treating_Pressure_psi", "Treating_Pressure_psi", "Slurry_Rate_bpm", "Treating_Pressure_psi", "Slurry_Rate_bpm",
    ]);
    expect(effective[2].gate?.channelName).toBe("Slurry_Rate_bpm");
    expect(effective[3].gate?.channelName).toBe("Slurry_Rate_bpm");
    expect(effective[2].expectedUnit).toBe("psi");
    const scanned = onCache.mock.calls.at(-1)?.[0] as WellTriageCache;
    expect(scanned.rules[2].channelName).toBe("Treating_Pressure");
    expect(scanned.channelMappings).toHaveLength(2);
    view.unmount();
    render(<WellTriagePanel projectId="well-a" cache={scanned} onCache={vi.fn()} onOpened={vi.fn()} />);
    await screen.findByText("2/2 processed");
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(4));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(scan.mock.calls[2][2]).toEqual(effective);
  }, 20_000);

  it("blocks incompatible mixed treatment schemas instead of repeatedly evaluating missing channels", async () => {
    const recordings = treatments.slice(0, 2);
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings });
    vi.spyOn(triageApi, "getProjectRecordingChannels").mockImplementation(async (_project, id) =>
      id === "id-0" ? falconChannels : falconChannels.map(channel => channel.unit === "psi" ? { ...channel, unit: "kPa" } : channel));
    const scan = vi.spyOn(triageApi, "scanProjectRecording");
    const cache: WellTriageCache = {
      projectId: "well-a", catalogKey: JSON.stringify(recordings.map(r => [r.recordingId, r.sourceContentHash, r.sourceSizeInBytes]).sort()),
      rows: [], scannedAt: "2026-12-31T15:00:00Z", rules: createFracQaQcProfile(),
    };
    render(<WellTriagePanel projectId="well-a" cache={cache} onCache={vi.fn()} onOpened={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Scan well" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("No compatible channel")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Confirm mappings" })).toBeDisabled();
    expect(scan).not.toHaveBeenCalled();
  });

  it("allows loading channel choices even with an unfinished custom rule", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: treatments.slice(0, 1) });
    vi.spyOn(triageApi, "getProjectRecordingChannels").mockResolvedValue(falconChannels);
    render(<WellTriagePanel projectId="well-a" cache={null} onCache={vi.fn()} onOpened={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /QA\/QC rules/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add rule" }));
    expect(screen.getByRole("button", { name: "Scan well" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Load channels" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Load channels" })).not.toBeInTheDocument());
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Channel" }));
    expect(await screen.findByRole("option", { name: "Treating_Pressure_psi" })).toBeInTheDocument();
  });

  it("reports a failed schema check once and preserves the previous scan", async () => {
    const recordings = treatments.slice(0, 2);
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings });
    vi.spyOn(triageApi, "getProjectRecordingChannels").mockRejectedValue(new Error("Archive missing"));
    const scan = vi.spyOn(triageApi, "scanProjectRecording");
    const cache: WellTriageCache = {
      projectId: "well-a", catalogKey: JSON.stringify(recordings.map(r => [r.recordingId, r.sourceContentHash, r.sourceSizeInBytes]).sort()),
      rows: recordings.map((r, i) => ({ recordingId: r.recordingId, file: result(i) })),
      scannedAt: "2026-12-31T15:00:00Z", rules: createFracQaQcProfile(),
    };
    render(<WellTriagePanel projectId="well-a" cache={cache} onCache={vi.fn()} onOpened={vi.fn()} />);
    await screen.findByText("2/2 processed");
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    expect(await screen.findByText(/Unable to verify channel compatibility for 2 of 2 treatments/)).toBeInTheDocument();
    expect(screen.getByText("2/2 processed")).toBeInTheDocument();
    expect(scan).not.toHaveBeenCalled();
  });

  it("keeps an eighteen-rule panel compact, collapsible, and resizable without losing rules or scan results", async () => {
    const recordings = treatments.slice(0, 9);
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings });
    const scan = vi.spyOn(triageApi, "scanProjectRecording").mockImplementation(async (_well, id) => result(Number(id.slice(3))));
    const rules = Array.from({ length: 18 }, (_, index) => ({
      ...createDefaultTriageRules()[index % 2], id: `test-rule-${index}`, name: `Check ${index + 1}`,
    }));
    const cache: WellTriageCache = {
      projectId: "well-a",
      catalogKey: JSON.stringify(recordings.map(r => [r.recordingId, r.sourceContentHash, r.sourceSizeInBytes]).sort()),
      rules, rows: recordings.map((recording, index) => ({ recordingId: recording.recordingId, file: result(index) })),
      scannedAt: "2026-12-31T15:00:00Z",
    };
    render(<WellTriagePanel projectId="well-a" cache={cache} onCache={vi.fn()} onOpened={vi.fn()} />);
    const toggle = await screen.findByRole("button", { name: "QA/QC rules (18/18 enabled)" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByText("9/9 processed")).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByRole("region", { name: "QA/QC rule list" });
    expect(within(list).getAllByRole("switch")).toHaveLength(18);
    expect(within(list).getAllByRole("button", { name: /^Edit rule / })).toHaveLength(18);
    expect(within(list).queryByRole("textbox", { name: "Rule name (optional)" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rule library" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add rule" })).toBeInTheDocument();
    const divider = screen.getByRole("separator", { name: "Resize QA/QC rules and treatment matrix" });
    const initialHeight = Number(divider.getAttribute("aria-valuenow"));
    fireEvent.keyDown(divider, { key: "ArrowDown", shiftKey: true });
    expect(divider).toHaveAttribute("aria-valuenow", String(initialHeight + 50));
    fireEvent.keyDown(divider, { key: "Home" });
    expect(divider).toHaveAttribute("aria-valuenow", divider.getAttribute("aria-valuemin"));
    fireEvent.keyDown(divider, { key: "ArrowUp" });
    expect(divider).toHaveAttribute("aria-valuenow", divider.getAttribute("aria-valuemin"));
    fireEvent.keyDown(divider, { key: "End" });
    expect(divider).toHaveAttribute("aria-valuenow", divider.getAttribute("aria-valuemax"));
    fireEvent.keyDown(divider, { key: "ArrowDown" });
    expect(divider).toHaveAttribute("aria-valuenow", divider.getAttribute("aria-valuemax"));
    fireEvent.doubleClick(divider);
    expect(divider).toHaveAttribute("aria-valuenow", String(initialHeight));
    const capture = vi.fn();
    const release = vi.fn();
    Object.assign(divider, { setPointerCapture: capture, hasPointerCapture: () => true, releasePointerCapture: release });
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientY: 300 });
    expect(capture).toHaveBeenCalledWith(1);
    fireEvent.pointerMove(divider, { pointerId: 2, clientY: 400 });
    expect(divider).toHaveAttribute("aria-valuenow", String(initialHeight));
    fireEvent.pointerMove(divider, { pointerId: 1, clientY: 350 });
    expect(divider).toHaveAttribute("aria-valuenow", String(initialHeight + 50));
    fireEvent.pointerUp(divider, { pointerId: 1, clientY: 350 });
    expect(release).toHaveBeenCalledWith(1);
    fireEvent.pointerMove(divider, { pointerId: 1, clientY: 450 });
    expect(divider).toHaveAttribute("aria-valuenow", String(initialHeight + 50));

    fireEvent.click(within(list).getByRole("switch", { name: /Enable rule 18:/ }));
    expect(screen.getByText(/Rules have changed/)).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.queryByRole("region", { name: "QA/QC rule list" })).not.toBeInTheDocument();
    expect(screen.getByText("9/9 processed")).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByRole("separator")).toHaveAttribute("aria-valuenow", String(initialHeight + 50));
    expect(screen.getByRole("switch", { name: /Enable rule 18:/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Scan well" }));
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(9));
    await waitFor(() => expect(screen.getByRole("button", { name: "Scan well" })).toBeEnabled());
    expect(scan.mock.calls[0][2]).toHaveLength(17);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("separator")).toHaveAttribute("aria-valuenow", String(initialHeight + 50));
    expect(screen.queryByText(/Rules have changed/)).not.toBeInTheDocument();
  }, 20_000);

  it("expands newly added rules and keeps invalid rules editable while blocking scans", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: treatments.slice(0, 1) });
    render(<WellTriagePanel projectId="well-a" cache={null} onCache={vi.fn()} onOpened={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /QA\/QC rules/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add rule" }));
    expect(screen.getByRole("button", { name: /Collapse rule 3:/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("textbox", { name: "Rule name (optional)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan well" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /QA\/QC rules/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Rule 3 needs a channel name.");
    expect(screen.getByRole("button", { name: "Scan well" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /QA\/QC rules/ }));
    expect(screen.getByRole("button", { name: /Collapse rule 3:/ })).toHaveAttribute("aria-expanded", "true");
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

