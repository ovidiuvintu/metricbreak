import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // tsc emit sits beside the sources. Load the TypeScript modules.
    extensions: [".mjs", ".mts", ".ts", ".tsx", ".jsx", ".js", ".json"],
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setupTests.ts",
    exclude: ["**/node_modules/**", "**/dist/**", "**/*.js"],
  },
});
