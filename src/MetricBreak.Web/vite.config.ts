import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { buildMetadataDefines } from "./buildMetadata.ts";

export default defineConfig({
    define: buildMetadataDefines(),
    plugins: [react()],
    resolve: {
        // Prefer the TypeScript sources over a compiled .js file beside them.
        extensions: [".mjs", ".mts", ".ts", ".tsx", ".jsx", ".js", ".json"],
    },
    server: {
        proxy: {
            "/api": {
                target: process.env.METRICBREAK_API_URL ?? "http://localhost:5069",
                changeOrigin: true,
            },
        },
    },
});
