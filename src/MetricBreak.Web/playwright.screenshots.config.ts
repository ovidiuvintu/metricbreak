import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config.ts";

// Opt-in documentation capture. Reuse the isolated API, temporary workspace and
// non-default ports from the normal Playwright configuration. Do not run against
// a customer's active instance or create files in their project directories.
export default defineConfig({
  ...base,
  testDir: "./screenshot-tests",
  outputDir: "./test-results/readme-screenshots",
  retries: 0,
  projects: [{
    name: "chromium",
    use: {
      ...devices["Desktop Chrome"],
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
      colorScheme: "dark",
      reducedMotion: "reduce",
      locale: "en-US",
      timezoneId: "UTC",
    },
  }],
});
