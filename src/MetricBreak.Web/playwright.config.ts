import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The API stores recordings and investigations under a local data folder.
// Point it at a throwaway folder so a test run never touches real workspace data.
const dataRoot = mkdtempSync(join(tmpdir(), "metricbreak-e2e-"));

// Separate from the dev defaults (5069 and 5173) so a running dev API is never reused or hit.
const apiPort = 5169;
const webPort = 5273;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${webPort}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // Build the API first (npm run e2e does), then run it without a rebuild.
      command: "dotnet run --no-build --no-launch-profile --project ../MetricBreak.Api",
      url: `http://localhost:${apiPort}/openapi/v1.json`,
      env: {
        ASPNETCORE_URLS: `http://localhost:${apiPort}`,
        ASPNETCORE_ENVIRONMENT: "Development",
        METRICBREAK_DATA_DIR: dataRoot,
        METRICBREAK_WORKSPACE_DIR: join(dataRoot, "workspace"),
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --port ${webPort} --strictPort`,
      url: `http://localhost:${webPort}`,
      env: { VITE_METRICBREAK_PRESENTATION_DEFAULT: "general", METRICBREAK_API_URL: `http://localhost:${apiPort}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
