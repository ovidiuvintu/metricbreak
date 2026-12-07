const storageKey = "metricbreak-default-projects-folder";

export function readDefaultProjectsFolder(): string {
  try {
    return localStorage.getItem(storageKey) ?? "";
  } catch {
    return "";
  }
}

export function saveDefaultProjectsFolder(folder: string): void {
  const value = folder.trim();
  if (value) localStorage.setItem(storageKey, value);
  else localStorage.removeItem(storageKey);
}

export function isAbsoluteProjectFolder(folder: string): boolean {
  return /^[a-z]:[\\/]/i.test(folder) || folder.startsWith("/") ||
    /^\\\\[^\\/]+[\\/][^\\/]+/.test(folder);
}

export function suggestProjectRoot(folder: string, name: string): string {
  const root = folder.trim();
  const windows = /^[a-z]:/i.test(root) || root.startsWith("\\\\");
  // The suggestion must be a single directory even when the project name contains slashes.
  // Control characters are invalid in Windows file names, so the pattern matches them on purpose.
  // eslint-disable-next-line no-control-regex
  let directory = name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/[ .]+$/, "");
  if (!root || !directory) return "";
  if (windows && /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(directory))
    directory = "_" + directory;

  const separator = windows ? "\\" : "/";
  return root.replace(windows ? /[\\/]+$/ : /\/+$/, "") + separator + directory;
}
