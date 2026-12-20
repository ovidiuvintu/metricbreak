import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

// Opt-in: real generator + real API and browser. Reuse the existing isolated
// data root and non-development ports. Never run alongside the regular E2E suite.
export default defineConfig({
  ...base,
  testDir: "./generated-samples-tests",
  outputDir: "./test-results/generated-samples",
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: { ...base.use, locale: "en-US", timezoneId: "UTC" },
});
