// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildMetadataDefines } from "./buildMetadata.ts";

afterEach(() => vi.unstubAllEnvs());

describe("buildMetadataDefines", () => {
  it("reads the canonical product version and stamps the requested build", () => {
    const manifest: { version: string } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
    vi.stubEnv("METRICBREAK_VERSION", manifest.version);
    vi.stubEnv("METRICBREAK_BUILD_ID", "abc123-ci.42");
    expect(buildMetadataDefines()).toEqual({
      __METRICBREAK_VERSION__: JSON.stringify(manifest.version),
      __METRICBREAK_BUILD_ID__: JSON.stringify("abc123-ci.42"),
    });
  });

  it("explicitly identifies unstamped local builds", () => {
    vi.stubEnv("METRICBREAK_VERSION", "");
    vi.stubEnv("METRICBREAK_BUILD_ID", "");
    expect(buildMetadataDefines().__METRICBREAK_BUILD_ID__).toBe(JSON.stringify("local"));
  });

  it("rejects mismatched image versions and invalid build identifiers", () => {
    vi.stubEnv("METRICBREAK_BUILD_ID", "abc123");
    vi.stubEnv("METRICBREAK_VERSION", "not-the-product-version");
    expect(() => buildMetadataDefines()).toThrow("METRICBREAK_VERSION must match");
    vi.stubEnv("METRICBREAK_VERSION", "");
    vi.stubEnv("METRICBREAK_BUILD_ID", "bad+build");
    expect(() => buildMetadataDefines()).toThrow("METRICBREAK_BUILD_ID must contain");
  });
});
