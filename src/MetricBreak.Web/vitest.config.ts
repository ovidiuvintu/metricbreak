import { defineConfig } from "vitest/config";
import { buildMetadataDefines } from "./buildMetadata.ts";

export default defineConfig({
  define: buildMetadataDefines(),
  resolve: {
    // Prefer the TypeScript sources over a compiled .js file beside them.
    extensions: [".mjs", ".mts", ".ts", ".tsx", ".jsx", ".js", ".json"],
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setupTests.ts",
      exclude: ["**/node_modules/**", "**/dist/**", "**/*.js", "e2e/**", "screenshot-tests/**", "generated-samples-tests/**", "benchmarks/**"],
      testTimeout: 30000,
      hookTimeout: 30000,
      maxWorkers: 1,
      fileParallelism: false,
  },
});
