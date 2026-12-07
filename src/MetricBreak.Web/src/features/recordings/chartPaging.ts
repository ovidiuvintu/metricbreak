export const PAGE_SIZE = 5000;

export function alignedPageStarts(windowStart: number, windowEnd: number): number[] {
  if (windowEnd <= windowStart) return [];
  const first = Math.floor(windowStart / PAGE_SIZE) * PAGE_SIZE;
  const last = Math.floor((windowEnd - 1) / PAGE_SIZE) * PAGE_SIZE;
  const starts: number[] = [];
  for (let start = first; start <= last; start += PAGE_SIZE) starts.push(start);
  return starts;
}

export function pageStartForSequence(sequence: number, sampleCount: number): number {
  if (sampleCount <= 0) return 0;
  const last = Math.floor((sampleCount - 1) / PAGE_SIZE) * PAGE_SIZE;
  return Math.max(0, Math.min(last, Math.floor(sequence / PAGE_SIZE) * PAGE_SIZE));
}

// Follow the replay cursor near a fixed spot instead of jumping whole pages.
const PLAYBACK_SLIDE_ANCHOR = 0.75;

export function slidingWindowStart(
  windowStart: number,
  sequence: number,
  sampleCount: number,
  forward: boolean,
): number | null {
  if (sampleCount <= 0) return null;
  const windowSize = Math.min(PAGE_SIZE, sampleCount);
  const maxStart = Math.max(0, sampleCount - windowSize);
  const start = Math.max(0, Math.min(maxStart, windowStart));
  const end = Math.min(sampleCount, start + windowSize);
  const anchor = forward ? PLAYBACK_SLIDE_ANCHOR : 1 - PLAYBACK_SLIDE_ANCHOR;
  const desired = Math.round(sequence - anchor * windowSize);
  const clamped = Math.max(0, Math.min(maxStart, desired));
  if (clamped === start) return null;

  const outside = sequence < start || sequence >= end;
  if (outside) return clamped;
  if (forward && clamped < start) return null;
  if (!forward && clamped > start) return null;
  return clamped;
}
