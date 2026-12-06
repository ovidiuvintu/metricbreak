import { useCallback, useRef, useState } from "react";
import type { InvestigationUiState } from "../investigations/investigationTypes";
import type { ChartViewportReader } from "./RecordingChart";

export function useRecordingChartViewport() {
  const [viewportFocusRequestId, setViewportFocusRequestId] = useState(0);
  const [viewportFocusSequence, setViewportFocusSequence] = useState<number | null>(null);
  const [restoreChartViewportRequestId, setRestoreChartViewportRequestId] =
    useState(0);
  const [restoreChartViewport, setRestoreChartViewport] =
    useState<InvestigationUiState["chartViewport"]>(null);
  const chartViewportReaderRef = useRef<ChartViewportReader | null>(null);
  const retainedChartViewportRef = useRef<InvestigationUiState["chartViewport"]>(null);

  const readViewport = useCallback(
    () => chartViewportReaderRef.current?.read() ?? retainedChartViewportRef.current,
    [],
  );
  const retainViewport = useCallback((viewport: InvestigationUiState["chartViewport"]) => {
    retainedChartViewportRef.current = viewport ?? null;
  }, []);
  const focusViewport = (sequence: number) => {
    setViewportFocusSequence(sequence);
    setViewportFocusRequestId((value) => value + 1);
  };
  const restoreViewport = (viewport: InvestigationUiState["chartViewport"]) => {
    setRestoreChartViewport(viewport);
    setRestoreChartViewportRequestId((value) => value + 1);
  };

  const registerChartViewportReader = useCallback(
    (reader: ChartViewportReader | null) => {
      if (!reader) {
        const latest = chartViewportReaderRef.current?.read() ?? null;
        if (latest) retainedChartViewportRef.current = latest;
      }
      chartViewportReaderRef.current = reader;
    },
    [],
  );

  return {
    viewportFocusRequestId, viewportFocusSequence, restoreChartViewportRequestId,
    restoreChartViewport, focusViewport, restoreViewport, readViewport,
    retainViewport, registerChartViewportReader,
  };
}
