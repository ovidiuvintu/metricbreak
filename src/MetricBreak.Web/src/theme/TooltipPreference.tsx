import { createContext, useContext, type ReactNode } from "react";

const TooltipPreferenceContext = createContext(true);

export function TooltipPreferenceProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return (
    <TooltipPreferenceContext.Provider value={enabled}>
      {children}
    </TooltipPreferenceContext.Provider>
  );
}

export function useTooltipsEnabled() {
  return useContext(TooltipPreferenceContext);
}
