import { useEffect, useState } from "react";
import { projectApi, type WellIdentity } from "../projects/projectApi";
export function useWellIdentity(open: boolean, projectId?: string) {
  const [result, setResult] = useState<{ id: string; identity?: WellIdentity; error?: string } | null>(null);
  useEffect(() => {
    setResult(null);
    if (!open || !projectId) return;
    let cancelled = false;
    projectApi.getWellIdentity(projectId).then(identity => {
      if (!cancelled) setResult({ id: projectId, identity });
    }).catch(e => { if (!cancelled) setResult({ id: projectId, error: String(e) }); });
    return () => { cancelled = true; };
  }, [open, projectId]);
  return result && result.id === projectId ? result : null;
}
