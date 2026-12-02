/**
 * The app itself, started by main.tsx once the bridge to the Rust core and your saved state are
 * in place (the modules below read both as they load).
 */
import "./lib/persist";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { initTaskbar } from "./lib/taskbar";
import { initDiscord } from "./lib/discord";
import { initLinks } from "./lib/links";
import { initShares } from "./lib/share";
import { initDownloads } from "./lib/downloads";
import { useSettings } from "./lib/settings";
import { revealWindow } from "./platform/tauri";

// A clicked button keeps focus: the next key (Space!) would press it again and draw an outline.
// After a mouse click, let go of it (text fields keep focus).
document.addEventListener(
  "click",
  (e) => {
    if (e.detail === 0) return; // keyboard "click" (Enter / Space on purpose)
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body && !el.matches("input, textarea, select, [contenteditable]")) el.blur();
  },
  true,
);

initTaskbar();
initDiscord();
initLinks();
initShares();
initDownloads();
// Settings → Playback → "Start Glint when your PC starts" (on unless you turned it off)
void window.glint?.autostart?.(useSettings.getState().openAtLogin);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// show the window once the first frame is drawn (no white flash)
requestAnimationFrame(() => requestAnimationFrame(revealWindow));
