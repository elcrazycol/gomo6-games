import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  plugins: [react()],
  base: "/",
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
      "@engine": path.resolve(root, "../src/games"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5199,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:3100",
    },
    fs: {
      allow: [path.resolve(root, "..")],
    },
  },
  build: {
    outDir: path.resolve(root, "dist"),
    emptyOutDir: true,
    target: "es2022",
  },
});
