
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
    plugins: [react()],
    resolve: {
        // tsc emit sits beside the sources. Load the TypeScript modules.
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
