import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: path.resolve(process.cwd(), "admin"),
  base: "/admin/",
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3000",
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: path.resolve(process.cwd(), "public", "admin"),
    emptyOutDir: true,
    sourcemap: false,
    target: "es2022"
  }
});
