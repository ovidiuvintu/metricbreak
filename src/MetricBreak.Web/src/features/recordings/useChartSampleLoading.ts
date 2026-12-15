import { useLayoutEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { alignedPageStarts, PAGE_SIZE } from "./chartPaging";
import { recordingApi } from "./recordingApi";
import type { RecordingDiscontinuity, SampleRangeItem } from "./sampleTypes";

class ChartPageCache {
  private readonly pages = new Map<number, SampleRangeItem[]>();
  private readonly boundaries = new Map<number, RecordingDiscontinuity[]>();
  private readonly pending = new Map<number, Promise<SampleRangeItem[]>>();
  private readonly sessionId: string;
  private readonly sampleCount: number;

  constructor(sessionId: string, sampleCount: number) {
    this.sessionId = sessionId;
    this.sampleCount = sampleCount;
  }

  request(start: number): Promise<SampleRangeItem[]> {
    const cached = this.pages.get(start);
    if (cached) return Promise.resolve(cached);
    const existing = this.pending.get(start);
    if (existing) return existing;
    const promise = recordingApi.getSamples(this.sessionId, start, Math.min(PAGE_SIZE, this.sampleCount - start))
      .then((result) => {
        this.pages.set(start, result.samples);
        this.boundaries.set(start, result.discontinuities ?? []);
        if (this.pages.size > 5) {
          const oldest = this.pages.keys().next().value;
          if (oldest !== undefined) {
            this.pages.delete(oldest);
            this.boundaries.delete(oldest);
          }
        }
        return result.samples;
      })
      .finally(() => { this.pending.delete(start); });
    this.pending.set(start, promise);
    return promise;
  }

  discontinuities(start: number, end: number): RecordingDiscontinuity[] {
    const unique = new Map<number, RecordingDiscontinuity>();
    for (const page of alignedPageStarts(start, end)) {
      for (const boundary of this.boundaries.get(page) ?? []) {
        if (boundary.nextSequence >= start && boundary.previousSequence < end) unique.set(boundary.nextSequence, boundary);
      }
    }
    return [...unique.values()].sort((left, right) => left.nextSequence - right.nextSequence);
  }

  stitch(start: number, end: number): SampleRangeItem[] | null {
    if (end <= start) return [];
    const parts: SampleRangeItem[] = [];
    for (const aligned of alignedPageStarts(start, end)) {
      const page = this.pages.get(aligned);
      if (!page) return null;
      parts.push(...page);
    }
    const sliced = parts.filter((sample) => sample.sequence >= start && sample.sequence < end);
    return sliced.length > 0 ? sliced : null;
  }
}

interface ChartSampleLoadingInput {
  sessionId: string;
  sampleCount: number;
  pageStart: number;
  pageEnd: number;
  stageKey: string | null;
  selectedChannelCount: number;
  playbackState: "stopped" | "playing" | "paused";
  samplesRef: RefObject<SampleRangeItem[]>;
  samplesWindowRef: RefObject<{ start: number; end: number } | null>;
  setSamples: Dispatch<SetStateAction<SampleRangeItem[]>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  onWindowChange: () => void;
}

export function useChartSampleLoading({
  sessionId, sampleCount, pageStart, pageEnd, stageKey, selectedChannelCount, playbackState,
  samplesRef, samplesWindowRef, setSamples, setLoading, setError, onWindowChange,
}: ChartSampleLoadingInput) {
  const cache = useMemo(() => new ChartPageCache(sessionId, sampleCount), [sessionId, sampleCount]);
  const onWindowChangeRef = useRef(onWindowChange);
  onWindowChangeRef.current = onWindowChange;
  const [context, setContext] = useState<{ key: string; discontinuities: RecordingDiscontinuity[] } | null>(null);
  const contextKey = `${sessionId}:${sampleCount}:${pageStart}:${pageEnd}`;

  useLayoutEffect(() => {
    let cancelled = false;
    onWindowChangeRef.current();
    if (sampleCount <= 0 || pageStart >= sampleCount || selectedChannelCount === 0) {
      setSamples([]);
      setLoading(false);
      setError("");
      return;
    }

    const windowEnd = pageEnd;
    const publish = () => {
      const stitched = cache.stitch(pageStart, windowEnd);
      if (!stitched) return false;
      if (!cancelled) {
        samplesWindowRef.current = { start: pageStart, end: windowEnd };
        setSamples(stitched);
        setContext({ key: contextKey, discontinuities: cache.discontinuities(pageStart, windowEnd) });
        setLoading(false);
        setError("");
      }
      return true;
    };

    if (!publish()) {
      if (samplesRef.current.length === 0 || stageKey) {
        setLoading(true);
        setError("");
      }
      void Promise.all(alignedPageStarts(pageStart, windowEnd).map((start) => cache.request(start)))
        .then(() => {
          if (!cancelled && !publish()) {
            setError("Unable to load recording samples.");
            setLoading(false);
          }
        })
        .catch((caught: unknown) => {
          if (cancelled) return;
          setError(caught instanceof Error ? caught.message : "Unable to load recording samples.");
          setLoading(false);
        });
    }

    const covered = alignedPageStarts(pageStart, windowEnd);
    const neighbors = [(covered[0] ?? pageStart) - PAGE_SIZE, (covered[covered.length - 1] ?? pageStart) + PAGE_SIZE];
    for (const neighbor of neighbors) {
      if (neighbor >= 0 && neighbor < sampleCount) {
        void cache.request(neighbor).catch(() => { /* Retry on actual navigation. */ });
      }
    }
    return () => { cancelled = true; };
  }, [cache, contextKey, pageStart, pageEnd, sampleCount, stageKey, selectedChannelCount, playbackState, samplesRef, samplesWindowRef, setSamples, setLoading, setError]);
  return context?.key === contextKey ? context : null;
}
