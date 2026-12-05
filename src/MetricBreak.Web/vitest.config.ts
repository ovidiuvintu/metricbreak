import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    extensions: [".mjs", ".mts", ".ts", ".tsx", ".jsx", ".js", ".json"],
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setupTests.ts",
    exclude: ["**/node_modules/**", "**/dist/**", "**/*.js"],
  },
});
