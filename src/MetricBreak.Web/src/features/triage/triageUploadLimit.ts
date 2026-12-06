// Matches MetricBreak.Api.UploadLimits.MaxFileBytes.
export const MAX_TRIAGE_UPLOAD_BYTES = 512 * 1024 * 1024;

export interface NamedSize {
  name: string;
  size: number;
}

export function fitUpload<T extends NamedSize>(
  files: readonly T[],
  limit = MAX_TRIAGE_UPLOAD_BYTES,
): { included: T[]; omitted: T[] } {
  const included: T[] = [];
  const omitted: T[] = [];
  let used = 0;
  for (const file of files) {
    if (file.size > limit || used + file.size > limit) {
      omitted.push(file);
      continue;
    }

    included.push(file);
    used += file.size;
  }

  return { included, omitted };
}

export function formatUploadSize(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  if (megabytes >= 10) return `${Math.round(megabytes)} MB`;
  return `${megabytes.toFixed(1)} MB`;
}

export function uploadLimitWarning(omitted: readonly NamedSize[]): string {
  const names = omitted.map((file) => `${file.name} (${formatUploadSize(file.size)})`);
  const listed = names.length <= 1
    ? names[0] ?? ""
    : names.length === 2
      ? `${names[0]} and ${names[1]}`
      : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
  return `Triage can upload ${formatUploadSize(MAX_TRIAGE_UPLOAD_BYTES)} at a time. Left out ${listed}.`;
}
