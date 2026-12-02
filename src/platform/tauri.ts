/**
 * The bridge between the UI and Glint's Rust core. It implements `window.glint` on top of Tauri's
 * commands and events, so the rest of the UI never talks to Tauri directly. Installed before the
 * app starts (see main.tsx); in a plain browser (`npm run dev:web`) it stays out of the way.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type EventCallback } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { writeImage } from "@tauri-apps/plugin-clipboard-manager";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { renderCard } from "../lib/cardRender";

export const inTauri = () => "__TAURI_INTERNALS__" in window;

/** Subscribe to a backend event; answers the unsubscribe function right away. */
function on<T>(event: string, cb: (payload: T) => void): () => void {
  let stop: (() => void) | null = null;
  let stopped = false;
  const handler: EventCallback<T> = (e) => cb(e.payload);
  void listen<T>(event, handler).then((un) => (stopped ? un() : (stop = un)));
  return () => {
    stopped = true;
    stop?.();
  };
}

const quiet = (p: Promise<unknown>) => void p.catch((e) => console.warn("[glint]", e));

/** Songs dropped onto the window or opened with Glint arrive here as well. */
const imported = new Set<(t: ImportedTrack[]) => void>();

function createBridge(): GlintBridge {
  const win = getCurrentWindow();
  return {
    store: {
      set: (key, value) => quiet(invoke("store_set", { key, value })),
      remove: (key) => quiet(invoke("store_remove", { key })),
    },
    sources: {
      search: (query, source) => invoke("sources_search", { query, source: source ?? "all" }),
      page: (id) => invoke("sources_page", { id }),
      radio: (id) => invoke("sources_radio", { id }),
      prefetch: (id) => quiet(invoke("sources_prefetch", { id })),
      warm: (id) => quiet(invoke("sources_warm", { id })),
      why: (id) => invoke("sources_why", { id }),
      track: (id) => invoke("sources_track", { id }),
      songVersion: (title, artist, length, not) => invoke("sources_song_version", { title, artist, length, not }),
    },
    spotify: {
      import: (url) => invoke("spotify_import", { url }),
      onProgress: (cb) => on("spotify:progress", cb),
    },
    minimize: () => quiet(win.minimize()),
    toggleMaximize: () => quiet(win.toggleMaximize()),
    close: () => quiet(win.close()),
    onMaximized: (cb) => {
      void win.isMaximized().then(cb);
      let stop: (() => void) | null = null;
      void win.onResized(() => void win.isMaximized().then(cb)).then((un) => (stop = un));
      return () => stop?.();
    },
    importMusic: (mode) => invoke("library_import", { mode }),
    removeTracks: (ids) => invoke("library_remove", { ids }),
    localLyrics: (id) => invoke("library_lyrics", { id }),
    geniusLyrics: (title, artist) => invoke("lyrics_genius", { title, artist }),
    saveImage: (dataUrl) => invoke("images_save", { dataUrl }),
    exportCard: async ({ card, name, mode }) => {
      const png = await renderCard(card);
      if (mode === "copy") {
        await writeImage(png);
        return { ok: true, copied: true };
      }
      const path = await invoke<string | null>("export_save_png", png, { headers: { "x-glint-name": encodeURIComponent(name) } });
      return path ? { ok: true, path } : { ok: false };
    },
    revealFile: (file) => quiet(revealItemInDir(file)),
    reveal: (file) => quiet(revealItemInDir(file)),
    cache: {
      stats: () => invoke("cache_stats"),
      set: (patch) => invoke("cache_set", { patch }),
      clear: (downloadsToo) => invoke("cache_clear", { downloadsToo }),
      open: () => quiet(invoke("cache_open")),
      liked: (ids) => quiet(invoke("cache_liked", { ids })),
    },
    appInfo: () => invoke("app_info"),
    openDataFolder: () => quiet(invoke("app_open_data")),
    autostart: (on) => invoke("app_autostart", { on }),
    share: {
      create: (snapshot) => invoke("share_create", { snapshot }),
      onOpen: (cb) => on("glint:share", cb),
    },
    onOpen: (cb) => on("glint:open", cb),
    youtube: {
      status: () => invoke("youtube_status"),
      signIn: () => invoke("youtube_sign_in"),
      cancel: () => quiet(invoke("youtube_cancel")),
      signOut: () => quiet(invoke("youtube_sign_out")),
      onStatus: (cb) => on("youtube:status", cb),
    },
    discord: {
      setSong: (song) => quiet(invoke("discord_set_song", { song })),
      setEnabled: (on) => quiet(invoke("discord_set_enabled", { on })),
      status: () => invoke("discord_status"),
    },
    setThumbarIcons: (icons) => quiet(invoke("thumbar_icons", { icons })),
    setThumbarState: (state) => quiet(invoke("thumbar_state", { state })),
    onThumbarAction: (cb) => on("thumbar:action", cb),
    onImported: (cb) => {
      imported.add(cb);
      const stop = on<ImportedTrack[]>("library:imported", cb);
      return () => (imported.delete(cb), stop());
    },
    onImportProgress: (cb) => on("library:progress", cb),
  };
}

/**
 * Fill this page's localStorage from Glint's state file, so a fresh install or an update starts
 * with your library. The first time, both are merged: for each saved thing the bigger copy wins
 * (the one with your history), and anything only one side has is kept.
 */
async function loadState(bridge: GlintBridge) {
  try {
    const file = await invoke<Record<string, string>>("store_load");
    const ls = window.localStorage;
    const first = !ls.getItem("glint:merged");
    const keys = new Set(Object.keys(file));
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k?.startsWith("glint") && k !== "glint:merged") keys.add(k);
    }
    for (const k of keys) {
      const saved = file[k];
      const here = ls.getItem(k);
      const keep = first ? (here != null && (saved == null || here.length > saved.length) ? here : saved) : (saved ?? here);
      if (keep == null) continue;
      if (keep !== here) ls.setItem(k, keep);
      if (keep !== saved) bridge.store.set(k, keep);
    }
    ls.setItem("glint:merged", "1");
  } catch (e) {
    console.error("[glint] loading saved state", e);
  }
}

/** Songs and folders dropped onto the window are imported. */
function acceptDrops() {
  void getCurrentWebview().onDragDropEvent(async (e) => {
    if (e.payload.type !== "drop" || !e.payload.paths.length) return;
    const tracks = await invoke<ImportedTrack[]>("library_import_paths", { paths: e.payload.paths }).catch(() => []);
    if (tracks.length) imported.forEach((cb) => cb(tracks));
  });
}

/** Sets up `window.glint` and the saved state. Call before anything else reads either. */
export async function installBridge() {
  if (!inTauri()) return;
  const bridge = createBridge();
  window.glint = bridge;
  await loadState(bridge);
  acceptDrops();
}

/** The UI is on screen: show the window (it starts hidden to avoid a white flash). */
export function revealWindow() {
  if (inTauri()) quiet(invoke("app_ready"));
}
