import { createContext, useContext } from "react";

export const TooltipPreferenceContext = createContext(true);

export function useTooltipsEnabled() {
  return useContext(TooltipPreferenceContext);
}
