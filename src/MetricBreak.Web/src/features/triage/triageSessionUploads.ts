const sessionUploads = new Map<string, File>();

export function clearTriageSessionUploads() {
  sessionUploads.clear();
}

export function uploadsFromSession(): Record<string, File> {
  return Object.fromEntries(sessionUploads);
}

export function storeSessionUploads(files: Record<string, File>) {
  sessionUploads.clear();
  for (const [path, file] of Object.entries(files)) {
    sessionUploads.set(path, file);
  }
}
