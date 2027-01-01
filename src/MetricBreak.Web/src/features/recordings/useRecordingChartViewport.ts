import { useCallback, useRef, useState } from "react";
import type { InvestigationUiState } from "../investigations/investigationTypes";
import type { ChartViewportReader } from "./RecordingChart";
import type { ChartSequenceRange } from "./chartDataZoom";

export function useRecordingChartViewport() {
  const [viewportFocusRequestId, setViewportFocusRequestId] = useState(0);
  const [viewportFocusSequence, setViewportFocusSequence] = useState<number | null>(null);
  const [viewportFocusRange, setViewportFocusRange] = useState<ChartSequenceRange | null>(null);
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
  const focusViewport = (sequence: number, range?: ChartSequenceRange) => {
    setViewportFocusSequence(sequence);
    setViewportFocusRange(range ?? null);
    setViewportFocusRequestId((value) => value + 1);
  };
  const restoreViewport = useCallback((viewport: InvestigationUiState["chartViewport"]) => {
    setRestoreChartViewport(viewport);
    setRestoreChartViewportRequestId((value) => value + 1);
  }, []);

  const resetViewport = useCallback(() => {
    setViewportFocusSequence(null);
    setViewportFocusRange(null);
    setRestoreChartViewport(null);
    retainedChartViewportRef.current = null;
  }, []);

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
    viewportFocusRequestId, viewportFocusSequence, viewportFocusRange, restoreChartViewportRequestId,
    restoreChartViewport, focusViewport, restoreViewport, resetViewport, readViewport,
    retainViewport, registerChartViewportReader,
  };
}
