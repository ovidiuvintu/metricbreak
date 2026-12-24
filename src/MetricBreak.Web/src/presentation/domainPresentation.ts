/// <reference types="vite/client" />
export type EngineeringDomain = "general" | "frac";
export const DOMAIN_STORAGE_KEY = "metricbreak-engineering-domain";

export function isEngineeringDomain(value: unknown): value is EngineeringDomain {
  return value === "general" || value === "frac";
}

export function readEngineeringDomain(): EngineeringDomain {
  try {
    const stored = localStorage.getItem(DOMAIN_STORAGE_KEY);
    if (isEngineeringDomain(stored)) return stored;
  } catch {
    // The application still works when browser storage is unavailable.
  }
  // The neutral regression suites use general mode; production defaults to frac.
  return import.meta.env.MODE === "test" ||
    (import.meta.env.DEV && import.meta.env.VITE_METRICBREAK_PRESENTATION_DEFAULT === "general")
    ? "general" : "frac";
}

export function writeEngineeringDomain(domain: EngineeringDomain): void {
  try {
    localStorage.setItem(DOMAIN_STORAGE_KEY, domain);
  } catch {
    // Continue using the preference in memory.
  }
}
