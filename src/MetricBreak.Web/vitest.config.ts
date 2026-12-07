import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Prefer the TypeScript sources over a compiled .js file beside them.
    extensions: [".mjs", ".mts", ".ts", ".tsx", ".jsx", ".js", ".json"],
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setupTests.ts",
    exclude: ["**/node_modules/**", "**/dist/**", "**/*.js", "e2e/**"],
  },
});
