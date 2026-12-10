import { renderCard } from "../lib/cardRender";

/** True in the build that is deployed as a website (see `npm run build:web`). */
export const IN_WEB = import.meta.env.VITE_GLINT_WEB === "1";

const WEB_ONLY = "This needs the Glint desktop app.";
const nothing = () => {};
const noListener = () => nothing;

async function api<T>(op: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const url = new URL(`/api/${op}`, window.location.origin);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error("Can't reach Glint right now. Check your connection.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body && body.error) || `Glint's server answered ${res.status}.`);
  return body as T;
}

/** Asks for the first bytes of a song so the server has already found its stream when you press play. */
const heated = new Set<string>();
function heat(id: string) {
  if (heated.has(id) || !/^(yt:|sc:)/.test(id)) return;
  heated.add(id);
  if (heated.size > 200) heated.clear();
  fetch(`/api/stream?id=${encodeURIComponent(id)}`, { headers: { range: "bytes=0-1" } }).catch(() => heated.delete(id));
}

const download = (png: Uint8Array, name: string) => {
  const url = URL.createObjectURL(new Blob([png as BlobPart], { type: "image/png" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${name}.png` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

/**
 * The browser's version of `window.glint`. Search, pages, radio and streaming go to the Rust
 * function in `api/glint.rs`; everything that only makes sense on a desktop (cache folder, global
 * shortcuts, taskbar, Discord, auto-update) is left out or does nothing.
 */
export function createWebBridge(): GlintBridge {
  const bridge: Partial<GlintBridge> = {
    store: { set: nothing, remove: nothing },
    sources: {
      search: (q, source) => api("search", { q, source: source ?? "all" }),
      page: (id) => api("page", { id }),
      radio: (id) => api("radio", { id }),
      track: (id) => api("track", { id }),
      songVersion: (title, artist, length, not) => api<string | null>("version", { title, artist, length, not }).catch(() => null),
      prefetch: (id) => heat(id),
      warm: (id) => heat(id),
      why: async () => null,
    },
    gate: {
      status: async () => ({ verified: true, authorized: true }),
      check: async () => ({ verified: true, authorized: true }),
      start: async () => {},
      invite: async () => {},
      onStatus: noListener,
    },
    imports: {
      link: () => Promise.reject(new Error("Importing playlists works in the Glint desktop app.")),
      clipboard: () => Promise.reject(new Error(WEB_ONLY)),
      file: () => Promise.reject(new Error(WEB_ONLY)),
      onProgress: noListener,
    },
    updates: { check: async () => null, install: async () => {}, onProgress: noListener },
    minimize: nothing,
    toggleMaximize: nothing,
    close: nothing,
    onMaximized: noListener,
    removeTracks: async () => {},
    localLyrics: async () => null,
    geniusLyrics: async () => null,
    saveImage: async (dataUrl) => dataUrl,
    exportCard: async ({ card, name, mode }) => {
      const png = await renderCard(card);
      if (mode === "copy" && navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([png as BlobPart], { type: "image/png" }) })]);
        return { ok: true, copied: true };
      }
      download(png, name);
      return { ok: true, path: `${name}.png` };
    },
    revealFile: nothing,
    reveal: nothing,
    hotkeys: { set: nothing, onKey: noListener },
    fullscreen: async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen?.();
    },
    appInfo: async () => ({ version: "web", build: 0, runtime: "web", webview: navigator.userAgent, data: "" }),
    openDataFolder: nothing,
    autostart: async () => ({ on: false, available: false }),
    share: { onOpen: noListener },
    onOpen: noListener,
    youtube: {
      status: async () => ({ state: "signed-out" }),
      signIn: () => Promise.reject(new Error(WEB_ONLY)),
      cancel: nothing,
      signOut: nothing,
      quality: nothing,
      onStatus: noListener,
    },
    dj: {
      plan: () => Promise.reject(new Error("The DJ works in the Glint desktop app.")),
      voice: () => Promise.reject(new Error("The DJ works in the Glint desktop app.")),
    },
    discord: { setSong: nothing, setEnabled: nothing, status: async () => ({ state: "off" }) },
    setThumbarIcons: nothing,
    setThumbarState: nothing,
    onThumbarAction: noListener,
    onImported: noListener,
    onImportProgress: noListener,
  };
  return bridge as GlintBridge;
}
