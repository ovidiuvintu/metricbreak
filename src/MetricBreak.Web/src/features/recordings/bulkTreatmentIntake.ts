import { isCsvFile } from "./recordingApi";
import type { TimestampPreview } from "./recordingApi";

export const MAX_BULK_CSV_FILES = 100;

export function headerSignature(columns: TimestampPreview["columns"]): string {
  return columns.map(column => `${column.name}\u0000${column.unit ?? ""}`).join("\n");
}

export function collectCsvFiles(files: Iterable<File>): { csvFiles: File[]; skipped: string[] } {
  const csvFiles: File[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    const label = file.webkitRelativePath || file.name;
    if (file.name.startsWith(".") || !isCsvFile(file)) {
      skipped.push(label);
      continue;
    }
    csvFiles.push(file);
  }
  csvFiles.sort((left, right) =>
    (left.webkitRelativePath || left.name).localeCompare(right.webkitRelativePath || right.name, undefined, {
      numeric: true, sensitivity: "base",
    }));
  return { csvFiles, skipped };
}

export function bulkIntakeLimitError(fileCount: number): string | null {
  if (fileCount === 0) return "Choose a folder or CSV files that contain at least one .csv treatment.";
  if (fileCount > MAX_BULK_CSV_FILES)
    return `At most ${MAX_BULK_CSV_FILES} CSV files can be imported at once.`;
  return null;
}
