import { readFileSync } from "node:fs";

export function buildMetadataDefines() {
  const manifest: { version: string } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version)) {
    throw new Error("The product version must be a semantic version without build metadata.");
  }
  const buildIdentifier = process.env.METRICBREAK_BUILD_ID || "local";
  if (!/^[0-9A-Za-z.-]+$/.test(buildIdentifier)) {
    throw new Error("METRICBREAK_BUILD_ID must contain only letters, digits, dots and hyphens.");
  }
  if (process.env.METRICBREAK_VERSION && process.env.METRICBREAK_VERSION !== manifest.version) {
    throw new Error("METRICBREAK_VERSION must match the product version in package.json.");
  }
  return {
    __METRICBREAK_VERSION__: JSON.stringify(manifest.version),
    __METRICBREAK_BUILD_ID__: JSON.stringify(buildIdentifier),
  };
}
