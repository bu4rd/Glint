import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist-worker",
    emptyOutDir: true,
    target: "es2022",
    minify: true,
    lib: { entry: "src/ytworker/index.ts", formats: ["iife"], name: "GlintWorker", fileName: () => "ytworker.js" },
  },
});
