import { ThemeProvider, createTheme } from "@mui/material/styles";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TriageMiniChart } from "./TriageMiniChart";
import type { TriageFile } from "./triageApi";

function createFile(): TriageFile {
  return {
    fileName: "pump.csv",
    filePath: "pump.csv",
    sizeInBytes: 20,
    lastWriteTimeUtc: null,
    status: "Scanned",
    error: null,
    sampleCount: 2,
    startTimestampNanoseconds: 0,
    endTimestampNanoseconds: 1,
    timestampStart: null,
    timestampEnd: null,
    timestampOrigin: null,
    channels: [],
    timestampQuality: null,
    missingData: null,
    importIssues: [],
    matchedRuleCount: 1,
    firstRuleSampleSequence: 0,
    firstRuleTimestamp: null,
    ruleResults: [
      {
        ruleIndex: 1,
        summary: "At least 1 duplicate timestamp group",
        status: "Unmatched",
        matchCount: 0,
        firstSampleSequence: null,
        firstTimestamp: null,
        detail: null,
      },
      {
        ruleIndex: 0,
        summary: "Pressure > 11",
        status: "Matched",
        matchCount: 2,
        firstSampleSequence: 0,
        firstTimestamp: null,
        detail: null,
      },
    ],
  };
}

describe("TriageMiniChart tooltip", () => {
  it("lists each rule and whether it was violated", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider theme={createTheme()}>
        <TriageMiniChart file={createFile()} onOpen={vi.fn()} />
      </ThemeProvider>,
    );

    await user.hover(screen.getByRole("button", { name: /pump\.csv/ }));

    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Pressure > 11 — Violated: Yes");
    expect(tooltip).toHaveTextContent("At least 1 duplicate timestamp group — Violated: No");
    expect(tooltip.textContent?.indexOf("Pressure > 11")).toBeLessThan(
      tooltip.textContent?.indexOf("duplicate timestamp") ?? -1,
    );
  });

  it("uses a green outline when no rule was violated", () => {
    const theme = createTheme();
    const file = createFile();
    file.matchedRuleCount = 0;
    file.ruleResults = file.ruleResults?.map((result) => ({ ...result, status: "Unmatched" })) ?? [];

    render(
      <ThemeProvider theme={theme}>
        <TriageMiniChart file={file} onOpen={vi.fn()} />
      </ThemeProvider>,
    );

    expect(screen.getByRole("button", { name: "pump.csv" }).parentElement).toHaveStyle({
      borderColor: theme.palette.success.main,
    });
  });

  it("removes the chart without opening it", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onRemove = vi.fn();
    render(
      <ThemeProvider theme={createTheme()}>
        <TriageMiniChart file={createFile()} onOpen={onOpen} onRemove={onRemove} />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Remove pump.csv" }));

    expect(onRemove).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("stays green when the file has data problems but no rule was violated", () => {
    const theme = createTheme();
    const file = createFile();
    file.matchedRuleCount = 0;
    file.ruleResults = file.ruleResults?.map((result) => ({ ...result, status: "Unmatched" })) ?? [];
    file.importIssues = ["A row was skipped."];
    file.missingData = {
      missingValueCount: 4,
      channelsWithMissingValues: 1,
    };
    file.timestampQuality = {
      cadenceSource: null,
      cadenceNanoseconds: null,
      duplicateGroupCount: 1,
      gapCount: 2,
      missingTimestampCount: 1,
      intervalMinimumNanoseconds: null,
      intervalMaximumNanoseconds: null,
    };

    render(
      <ThemeProvider theme={theme}>
        <TriageMiniChart file={file} onOpen={vi.fn()} />
      </ThemeProvider>,
    );

    expect(screen.getByRole("button", { name: "pump.csv" }).parentElement).toHaveStyle({
      borderColor: theme.palette.success.main,
    });
  });
});
