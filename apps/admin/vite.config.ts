import { defineConfig } from "vite";
const proxy = { "/v1": { target: process.env["ADMIN_API_TARGET"] ?? "http://127.0.0.1:3002" } };
export default defineConfig({
  server: { host: "127.0.0.1", port: 4174, strictPort: true, proxy },
  preview: { host: "127.0.0.1", port: 4174, strictPort: true, proxy },
  build: { sourcemap: false },
});
