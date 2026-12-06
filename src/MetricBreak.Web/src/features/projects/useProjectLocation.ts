import { useCallback, useState } from "react";
import { readDefaultProjectsFolder, suggestProjectRoot } from "./projectFolderPreference";

export function useProjectLocation() {
  const [name, setName] = useState("");
  const [rootOverride, setRootPath] = useState<string | null>(null);

  const reset = useCallback(() => {
    setName("");
    setRootPath(null);
  }, []);

  return {
    name,
    setName,
    rootPath: rootOverride ?? suggestProjectRoot(readDefaultProjectsFolder(), name),
    setRootPath,
    reset,
  };
}
