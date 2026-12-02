import { useLibrary } from "./library";

let last = "";
export function syncLikedDownloads(force = false) {
  const lib = useLibrary.getState();
  const ids = lib.liked.filter((id) => /^(yt:|sc:)/.test(id));
  const key = ids.join();
  if (key === last && !force) return;
  last = key;
  window.glint?.cache?.liked(ids);
}

export function initDownloads() {
  if (!window.glint?.cache) return;
  setTimeout(() => syncLikedDownloads(true), 4000);
  useLibrary.subscribe((s, prev) => s.liked !== prev.liked && syncLikedDownloads());
}
