import { useEffect, useRef, useState } from "react";
import { recordingApi } from "./recordingApi";
import type { CurrentSample } from "./sessionTypes";
import type { SampleRangeItem } from "./sampleTypes";

type WatchSample = CurrentSample | SampleRangeItem;

export function usePreviousWatchSample(
  sessionId: string | undefined,
  currentSample: CurrentSample | null,
  enabled: boolean,
): WatchSample | null {
  const [previousResult, setPreviousResult] = useState<{
    sessionId: string;
    currentSequence: number;
    sample: SampleRangeItem;
  } | null>(null);
  const seenSamplesRef = useRef(new Map<string, WatchSample>());
  const seenSessionRef = useRef<string | null>(null);
  const sequence = currentSample?.sequence;

  if (seenSessionRef.current !== (sessionId ?? null)) {
    seenSamplesRef.current.clear();
    seenSessionRef.current = sessionId ?? null;
  }

  const remember = (sample: WatchSample | null | undefined) => {
    if (!sessionId || !sample) return;
    const cache = seenSamplesRef.current;
    const key = `${sessionId}:${sample.sequence}`;
    cache.delete(key);
    cache.set(key, sample);
    while (cache.size > 64) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  };
  remember(currentSample);
  if (previousResult && previousResult.sessionId === sessionId) remember(previousResult.sample);

  const cached = sessionId && sequence != null && sequence > 0
    ? seenSamplesRef.current.get(`${sessionId}:${sequence - 1}`) ?? null
    : null;

  useEffect(() => {
    if (!enabled || !sessionId || sequence == null || sequence <= 0) return;
    if (seenSamplesRef.current.has(`${sessionId}:${sequence - 1}`)) return;

    let cancelled = false;
    void recordingApi.getSamples(sessionId, sequence - 1, 1)
      .then((response) => {
        if (cancelled) return;
        const preceding = response.samples.find((item) => item.sequence === sequence - 1);
        if (preceding) setPreviousResult({ sessionId, currentSequence: sequence, sample: preceding });
      })
      .catch((error: unknown) => {
        if (!cancelled) console.warn("Unable to load previous watch sample:", error);
      });
    return () => { cancelled = true; };
  }, [enabled, sessionId, sequence]);

  const fetched = previousResult != null && previousResult.sessionId === sessionId &&
    previousResult.currentSequence === sequence && previousResult.sample.sequence + 1 === sequence
    ? previousResult.sample : null;
  return cached ?? fetched;
}
