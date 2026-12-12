import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordingCatalogApi } from "../recordings/recordingCatalogApi";
import { recordingTimelineApi } from "../recordings/recordingTimelineApi";
import type { SessionState } from "../recordings/sessionTypes";
import { RecordingComparisonSection } from "./HitAnalysis";

const session: SessionState = {
  sessionId: "subject-session",
  recordingId: "subject",
  recordingName: "Subject",
  sampleCount: 10,
  executionState: "Ready",
  pauseReason: "",
  currentSample: { sequence: 0, timestampNanoseconds: 0, channels: {} },
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("RecordingComparisonSection", () => {
  it("shows excluded incompatible channels alongside compatible results", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: [{
      recordingId: "reference", name: "Reference", sourceName: "reference.csv",
      sourceContentHash: "hash", sourceSizeInBytes: 100, sampleCount: 10, importedAtUtc: "2026-01-01",
    }] });
    vi.spyOn(recordingTimelineApi, "getForSession").mockResolvedValue({ events: [], stages: [] });
    vi.spyOn(recordingCatalogApi, "getTimeline").mockResolvedValue({ events: [], stages: [] });
    const result = {
      referenceRecordingId: "reference", referenceName: "Reference", subjectSampleCount: 10,
      referenceSampleCount: 10, comparedSampleCount: 10, alignment: "sequence",
      unmatchedSubjectSampleCount: 0, unmatchedReferenceSampleCount: 0, maximumTimeDifferenceNanoseconds: null,
      subjectAnchorSequence: null, referenceAnchorSequence: null, onlyInSubject: [], onlyInReference: [],
      channels: [{ channelId: "flow", name: "Flow", unit: "bpm", valueType: "Numeric", comparedCount: 10,
        mismatchCount: 1, firstMismatchSequence: 1, maxAbsoluteDelta: 2, maxAbsoluteDeltaSequence: 1 }],
      incompatibleChannels: [
        { name: "Pressure", subjectUnit: "psi", referenceUnit: "bar", subjectValueType: "Numeric", referenceValueType: "Numeric", unitMismatch: true, valueTypeMismatch: false },
        { name: "Mode", subjectUnit: null, referenceUnit: null, subjectValueType: "Boolean", referenceValueType: "Categorical", unitMismatch: false, valueTypeMismatch: true },
        { name: "Rate", subjectUnit: null, referenceUnit: "bpm", subjectValueType: "Boolean", referenceValueType: "Numeric", unitMismatch: true, valueTypeMismatch: true },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(result), { status: 200 })));
    const user = userEvent.setup();
    render(<RecordingComparisonSection session={session} onInspectSample={vi.fn()} />);
    await user.click(await screen.findByRole("combobox", { name: "Known-good recording" }));
    await user.click(screen.getByRole("option", { name: /Reference/ }));
    await user.click(screen.getByRole("button", { name: "Compare" }));
    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent("Incompatible shared channels were excluded");
    expect(warning).toHaveTextContent("Pressure: unit psi vs bar");
    expect(warning).toHaveTextContent("Mode: type Boolean vs Categorical");
    expect(warning).toHaveTextContent("Rate: type Boolean vs Numeric; unit not specified vs bpm");
    expect(screen.getByText("Flow (bpm)")).toBeInTheDocument();
    expect(screen.queryByText("Every shared channel matches.")).not.toBeInTheDocument();

    result.channels = [];
    await user.click(screen.getByRole("button", { name: "Compare" }));
    expect(await screen.findByText(/No compatible shared channels could be compared/)).toBeInTheDocument();
    expect(screen.queryByText("Flow (bpm)")).not.toBeInTheDocument();
  });

  it("sends event anchors only in event mode when switching alignment", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: [{
      recordingId: "reference", name: "Reference", sourceName: "reference.csv",
      sourceContentHash: "hash", sourceSizeInBytes: 100, sampleCount: 10, importedAtUtc: "2026-01-01",
    }] });
    vi.spyOn(recordingTimelineApi, "getForSession").mockResolvedValue({
      events: [{ sampleSequence: 2, timestampNanoseconds: 2, name: "Subject event", description: null }],
      stages: [],
    });
    vi.spyOn(recordingCatalogApi, "getTimeline").mockResolvedValue({
      events: [{ sampleSequence: 4, timestampNanoseconds: 4, name: "Reference event", description: null }],
      stages: [],
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const params = new URL(String(input), "http://localhost").searchParams;
      const alignment = params.get("alignment");
      if (alignment !== "event" && (params.has("subjectAnchorSequence") || params.has("referenceAnchorSequence"))) {
        return new Response(JSON.stringify({ Error: "Event anchors can only be used with event alignment." }), { status: 400 });
      }
      return new Response(JSON.stringify({
        referenceRecordingId: "reference", referenceName: "Reference", subjectSampleCount: 10,
        referenceSampleCount: 10, comparedSampleCount: 8, alignment,
        unmatchedSubjectSampleCount: 2, unmatchedReferenceSampleCount: 3,
        maximumTimeDifferenceNanoseconds: params.get("maximumTimeDifferenceNanoseconds"),
        subjectAnchorSequence: alignment === "event" ? 2 : null,
        referenceAnchorSequence: alignment === "event" ? 4 : null,
        onlyInSubject: [], onlyInReference: [], channels: [], incompatibleChannels: [],
      }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<RecordingComparisonSection session={session} onInspectSample={vi.fn()} />);

    await user.click(await screen.findByRole("combobox", { name: "Known-good recording" }));
    await user.click(screen.getByRole("option", { name: /Reference/ }));
    await user.click(screen.getByRole("combobox", { name: "Align by" }));
    await user.click(screen.getByRole("option", { name: "Event" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Reference event" })).toBeEnabled());
    await user.click(screen.getByRole("combobox", { name: "This recording event" }));
    await user.click(screen.getByRole("option", { name: /Subject event/ }));
    await user.click(screen.getByRole("combobox", { name: "Reference event" }));
    await user.click(screen.getByRole("option", { name: /Reference event/ }));
    await user.click(screen.getByRole("button", { name: "Compare" }));
    await screen.findByText(/sample pairs using event alignment/);

    let params = new URL(String(fetchMock.mock.calls[0][0]), "http://localhost").searchParams;
    expect(params.get("subjectAnchorSequence")).toBe("2");
    expect(params.get("referenceAnchorSequence")).toBe("4");

    for (const [label, mode] of [["Timestamp", "time"], ["Sample number", "sequence"]]) {
      await user.click(screen.getByRole("combobox", { name: "Align by" }));
      await user.click(screen.getByRole("option", { name: label }));
      if (mode === "time") {
        const tolerance = screen.getByRole("textbox", { name: "Maximum time difference (ms)" });
        await user.type(tolerance, "-1");
        await user.click(screen.getByRole("button", { name: "Compare" }));
        expect(screen.getByRole("alert")).toHaveTextContent("Time tolerance must be a whole number");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await user.clear(tolerance);
        await user.type(tolerance, "125");
      }
      await user.click(screen.getByRole("button", { name: "Compare" }));
      await screen.findByText(new RegExp(`sample pairs using ${mode} alignment`));
      params = new URL(String(fetchMock.mock.lastCall?.[0]), "http://localhost").searchParams;
      expect(params.get("alignment")).toBe(mode);
      expect(params.has("subjectAnchorSequence")).toBe(false);
      expect(params.has("referenceAnchorSequence")).toBe(false);
      expect(params.get("maximumTimeDifferenceNanoseconds")).toBe(mode === "time" ? "125000000" : null);
      expect(screen.getByText(/Unmatched samples: 2 in this recording, 3 in the known-good recording/)).toBeInTheDocument();
      if (mode === "time") expect(screen.getByText(/Maximum time difference: 125000000 ns/)).toBeInTheDocument();
    }

    await user.click(screen.getByRole("combobox", { name: "Align by" }));
    await user.click(screen.getByRole("option", { name: "Event" }));
    await user.click(screen.getByRole("button", { name: "Compare" }));
    await screen.findByText(/sample pairs using event alignment/);
    params = new URL(String(fetchMock.mock.lastCall?.[0]), "http://localhost").searchParams;
    expect(params.get("subjectAnchorSequence")).toBe("2");
    expect(params.get("referenceAnchorSequence")).toBe("4");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
