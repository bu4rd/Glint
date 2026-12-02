/**
 * `glint-media://…` is how Glint names its own audio and pictures (songs, covers, your images).
 * Inside the app the Rust core serves that scheme; on Windows the webview reaches it at
 * `http://glint-media.localhost/…`. Everything shown or played goes through `media()`.
 */
const SCHEME = "glint-media://";
const served = "__TAURI_INTERNALS__" in window;

export function media(url: string): string;
export function media(url: string | null | undefined): string | undefined;
export function media(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (!served || !url.startsWith(SCHEME)) return url;
  return `http://glint-media.localhost/${url.slice(SCHEME.length)}`;
}
