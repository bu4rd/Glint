const SCHEME = "glint-media://";
const STREAM = "glint-media://stream/";
const served = "__TAURI_INTERNALS__" in window;
const web = import.meta.env.VITE_GLINT_WEB === "1";
const BASE = /Windows|Android/.test(navigator.userAgent) ? "http://glint-media.localhost/" : "glint-media://localhost/";

export function media(url: string): string;
export function media(url: string | null | undefined): string | undefined;
export function media(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (web && url.startsWith(STREAM)) return `/api/stream?id=${url.slice(STREAM.length)}`;
  if (!served || !url.startsWith(SCHEME)) return url;
  return BASE + url.slice(SCHEME.length);
}
