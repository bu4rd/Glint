import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** The UI. `npm run dev` runs it inside Glint (Tauri); `npm run dev:web` in a plain browser. */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 5199, strictPort: true },
  build: { target: "es2022" },
});
