import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Reuse the isolated, non-reusable test servers and disposable data root.
export default defineConfig({
  ...base,
  testDir: "./benchmarks",
  outputDir: "./test-results/commercial",
  retries: 0,
  timeout: 30 * 60_000,
  reporter: "list",
  use: { ...base.use, trace: "off", screenshot: "only-on-failure" },
});
