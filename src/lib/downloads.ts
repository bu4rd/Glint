import { create } from "zustand";
import { useLibrary } from "./library";

const streamed = (id: string) => /^(yt:|sc:)/.test(id);

export const useLikedOffline = create<{ on: boolean }>(() => ({ on: false }));

let last = "";
export async function syncDownloads(force = false) {
  const cache = window.glint?.cache;
  if (!cache) return;
  const { settings } = await cache.stats();
  useLikedOffline.setState({ on: settings.downloadLiked });
  const lib = useLibrary.getState();
  const lists = lib.playlists.filter((p) => lib.offline.includes(p.id)).flatMap((p) => p.trackIds);
  const ids = [...new Set([...(settings.downloadLiked ? lib.liked : []), ...lists])].filter(streamed);
  const key = ids.join();
  if (key === last && !force) return;
  last = key;
  cache.offline(ids);
}

export async function setLikedOffline(on: boolean) {
  useLikedOffline.setState({ on });
  await window.glint?.cache?.set({ downloadLiked: on });
  await syncDownloads(true);
}

export function initDownloads() {
  if (!window.glint?.cache) return;
  setTimeout(() => void syncDownloads(true), 4000);
  useLibrary.subscribe((s, prev) => (s.liked !== prev.liked || s.playlists !== prev.playlists || s.offline !== prev.offline) && void syncDownloads());
}
