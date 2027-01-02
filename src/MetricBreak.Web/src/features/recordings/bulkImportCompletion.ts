import type { WellAssignmentDestination } from "./recordingCatalogApi";

export interface BulkImportResult {
  name: string;
  status: "imported" | "skipped" | "failed";
  detail: string;
  destination?: "well" | "unassigned" | "unconfirmed";
  well?: WellAssignmentDestination;
}

export interface BulkImportSummary {
  imported: number;
  skipped: number;
  failed: number;
  assigned: number;
  unassigned: number;
  unconfirmed: number;
  wells: { well: WellAssignmentDestination; count: number }[];
}

// Only successful, confirmed assignments are offered as destinations. Do not
// infer an assignment from a planned well or an uncertain response.
export function summarizeBulkImport(results: readonly BulkImportResult[]): BulkImportSummary {
  const summary: BulkImportSummary = {
    imported: 0, skipped: 0, failed: 0, assigned: 0, unassigned: 0, unconfirmed: 0, wells: [],
  };
  const byWell = new Map<string, BulkImportSummary["wells"][number]>();
  for (const result of results) {
    summary[result.status]++;
    if (result.status !== "imported") continue;
    if (result.destination === "unassigned") summary.unassigned++;
    else if (result.destination === "well" && result.well) {
      summary.assigned++;
      const group = byWell.get(result.well.projectId);
      if (group) group.count++;
      else byWell.set(result.well.projectId, { well: result.well, count: 1 });
    } else summary.unconfirmed++;
  }
  summary.wells = [...byWell.values()];
  return summary;
}

export function bulkImportNoticeText(summary: BulkImportSummary): string {
  const details: string[] = [];
  if (summary.wells.length === 1) details.push(`${summary.assigned} assigned to ${summary.wells[0].well.wellName}`);
  else if (summary.wells.length > 1) details.push(`${summary.assigned} assigned across ${summary.wells.length} wells`);
  if (summary.unassigned) details.push(`${summary.unassigned} unassigned`);
  if (summary.unconfirmed) details.push(`${summary.unconfirmed} assignment unconfirmed`);
  if (summary.skipped) details.push(`${summary.skipped} skipped`);
  if (summary.failed) details.push(`${summary.failed} failed`);
  return `${summary.imported} ${summary.imported === 1 ? "treatment" : "treatments"} imported.${details.length ? ` ${details.join(" · ")}.` : ""}`;
}

export function importedWellLabel(well: WellAssignmentDestination): string {
  return well.apiUwi ? `${well.wellName} · ${well.apiUwi}` : well.wellName;
}
