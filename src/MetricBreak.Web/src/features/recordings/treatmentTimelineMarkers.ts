import type { AnomalySuggestion } from "./anomalyScanTypes";

// Cluster markers into 2%-wide screen-independent buckets. Clicks seek to
// the earliest actual finding in that bucket, never an interpolated sample.
export function buildTreatmentMarkers(suggestions: AnomalySuggestion[], sampleCount: number) {
  const clusters = new Map<number, AnomalySuggestion[]>();
  for (const finding of suggestions) {
    if (!Number.isSafeInteger(finding.triggerSequence) || finding.triggerSequence < 0 || finding.triggerSequence >= sampleCount) continue;
    const bucket = Math.min(49, Math.floor(finding.triggerSequence / Math.max(1, sampleCount - 1) * 50));
    const cluster = clusters.get(bucket) ?? [];
    cluster.push(finding);
    clusters.set(bucket, cluster);
  }
  return [...clusters.entries()].sort(([a], [b]) => a - b).map(([bucket, findings]) => {
    const sorted = [...findings].sort((a, b) => a.triggerSequence - b.triggerSequence || a.id.localeCompare(b.id));
    return { bucket, finding: sorted[0], count: sorted.length, percent: sorted[0].triggerSequence / Math.max(1, sampleCount - 1) * 100 };
  });
}
