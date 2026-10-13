import { defineConfig } from "vite";

// Same-origin local proxy: no CORS relaxation or API business changes.
export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
    proxy: {
      "/v1": { target: process.env["ADMIN_API_TARGET"] ?? "http://127.0.0.1:3000" },
    },
  },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: { sourcemap: false },
});
