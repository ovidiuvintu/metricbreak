const sessionUploads = new Map<string, File>();
let activeScope: string | null = null;

export function clearTriageSessionUploads(scope: string | null = null) {
  activeScope = scope;
  sessionUploads.clear();
}

export function uploadsFromSession(scope: string | null = null): Record<string, File> {
  return scope === activeScope ? Object.fromEntries(sessionUploads) : {};
}

export function storeSessionUploads(files: Record<string, File>, scope: string | null = null) {
  if (scope !== activeScope) return;
  sessionUploads.clear();
  for (const [path, file] of Object.entries(files)) {
    sessionUploads.set(path, file);
  }
}
