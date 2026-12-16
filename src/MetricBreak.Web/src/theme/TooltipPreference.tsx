import type { ReactNode } from "react";
import { TooltipPreferenceContext } from "./tooltipPreferenceContext";

export function TooltipPreferenceProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return (
    <TooltipPreferenceContext.Provider value={enabled}>
      {children}
    </TooltipPreferenceContext.Provider>
  );
}
