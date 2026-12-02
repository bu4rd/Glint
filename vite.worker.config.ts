import { defineConfig } from "vite";

/** The YouTube worker (src/ytworker): one self-contained script the Rust core injects into its hidden youtube.com page. */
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
