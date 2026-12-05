import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setupTests.ts",
    exclude: ["**/node_modules/**", "**/dist/**", "**/*.js"],
  },
});
