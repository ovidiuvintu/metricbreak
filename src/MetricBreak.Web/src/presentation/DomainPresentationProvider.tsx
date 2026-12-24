import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { readEngineeringDomain, writeEngineeringDomain, type EngineeringDomain } from "./domainPresentation";
import { fracLabels } from "./fracLabels";

type DomainText = (label: string) => string;
const generalText: DomainText = (label) => label;
const fracText: DomainText = (label) => Object.hasOwn(fracLabels, label) ? fracLabels[label] : label;

interface DomainPresentation {
  domain: EngineeringDomain;
  setDomain: (domain: EngineeringDomain) => void;
  text: DomainText;
}

const DomainContext = createContext<DomainPresentation>({
  domain: "general",
  setDomain: () => {},
  text: generalText,
});

export function DomainPresentationProvider({ children }: { children: ReactNode }) {
  const [domain, setCurrentDomain] = useState(readEngineeringDomain);
  const setDomain = useCallback((next: EngineeringDomain) => {
    setCurrentDomain(next);
    writeEngineeringDomain(next);
  }, []);
  const value = useMemo<DomainPresentation>(() => ({
    domain, setDomain, text: domain === "frac" ? fracText : generalText,
  }), [domain, setDomain]);
  return <DomainContext.Provider value={value}>{children}</DomainContext.Provider>;
}

export function useDomainPresentation(): DomainPresentation {
  return useContext(DomainContext);
}

// Pass only application-authored labels, never source values, names or notes.
export function useDomainText(): DomainText {
  return useDomainPresentation().text;
}
