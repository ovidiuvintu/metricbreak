export interface ReportFile {
  blob: Blob;
  fileName: string;
}

// The exact bytes returned by the report service are used for download.
export function downloadReportFile(file: ReportFile): void {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
