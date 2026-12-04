const SCHEME = "glint-media://";
const served = "__TAURI_INTERNALS__" in window;
const BASE = /Windows/.test(navigator.userAgent) ? "http://glint-media.localhost/" : "glint-media://localhost/";

export function media(url: string): string;
export function media(url: string | null | undefined): string | undefined;
export function media(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (!served || !url.startsWith(SCHEME)) return url;
  return BASE + url.slice(SCHEME.length);
}
