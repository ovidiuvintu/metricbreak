import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
    plugins: [react()],
    resolve: {
        // Prefer the TypeScript sources over a compiled .js file beside them.
        extensions: [".mjs", ".mts", ".ts", ".tsx", ".jsx", ".js", ".json"],
    },
    server: {
        proxy: {
            "/api": {
                target: "http://localhost:5069",
                changeOrigin: true,
            },
        },
    },
});
