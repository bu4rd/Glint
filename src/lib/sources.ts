import { useEffect, useState } from "react";
import type { Track } from "./types";

/** YouTube Music + SoundCloud, served by the Electron main process (electron/sources). */
export const sourcesAvailable = () => !!window.glint?.sources;

export const isStreamed = (t: Pick<Track, "kind">) => t.kind === "youtube" || t.kind === "soundcloud";

export function toTrack(r: RemoteTrack): Track {
  return {
    id: r.id,
    kind: r.source,
    title: r.title,
    artist: r.artist,
    album: r.album ?? "",
    albumArtist: r.artist,
    duration: r.duration,
    trackNo: null,
    year: null,
    genre: null,
    cover: r.cover,
    src: `glint-media://stream/${encodeURIComponent(r.id)}`,
    addedAt: Date.now(),
    artistId: r.artistId ?? undefined,
    artists: r.artists,
    albumId: r.albumId ?? undefined,
    explicit: r.explicit || undefined,
  };
}

function bridge() {
  const s = window.glint?.sources;
  if (!s) throw new Error("Streaming needs the Glint desktop app.");
  return s;
}

export const sources = {
  search: (q: string, source: StreamSource | "all" = "all") => bridge().search(q, source),
  page: (id: string) => bridge().page(id),
  radio: async (id: string) => (await bridge().radio(id)).map(toTrack),
  prefetch: (id: string) => window.glint?.sources?.prefetch(id),
  /** hovering a song: get its stream ready (no download) */
  warm: (id: string) => window.glint?.sources?.warm(id),
};

export const sourceLabel = (s: string) => (s === "youtube" ? "YouTube Music" : s === "soundcloud" ? "SoundCloud" : s === "audius" ? "Audius" : s === "local" ? "On this computer" : s);

const cache = new Map<string, Promise<unknown>>();

/** Start loading something useQuery will ask for, e.g. a page while you hover its card. */
export function warm<T>(key: string, fn: () => Promise<T>) {
  if (cache.has(key) || !sourcesAvailable()) return;
  const p = fn();
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  setTimeout(() => cache.delete(key), 10 * 60_000);
}

/** Cached async loader keyed by `key` (null = idle). Results are kept for 10 minutes. */
export function useQuery<T>(key: string | null, fn: () => Promise<T>) {
  const [state, setState] = useState<{ key: string | null; data: T | null; error: string | null }>({ key: null, data: null, error: null });
  useEffect(() => {
    if (!key) return setState({ key: null, data: null, error: null });
    let alive = true;
    setState((s) => (s.key === key ? s : { key, data: null, error: null }));
    let p = cache.get(key) as Promise<T> | undefined;
    if (!p) {
      p = fn();
      cache.set(key, p);
      p.catch(() => cache.delete(key));
      setTimeout(() => cache.delete(key), 10 * 60_000);
    }
    p.then(
      (data) => alive && setState({ key, data, error: null }),
      (e) => alive && setState({ key, data: null, error: e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : "Something went wrong" }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const mine = state.key === key;
  return { data: mine ? state.data : null, error: mine ? state.error : null, loading: !!key && (!mine || (!state.data && !state.error)) };
}

/** A bigger version of a cover url, for full-size artwork (YouTube and SoundCloud serve any size). */
export function hiRes(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/googleusercontent\.com|ggpht\.com/.test(url)) return url.replace(/=w\d+-h\d+[^&]*$/, "=w1200-h1200-l90-rj").replace(/=s\d+[^&]*$/, "=s1200");
  if (/sndcdn\.com/.test(url)) return url.replace(/-(large|t\d+x\d+|crop)\./, "-t500x500.");
  return url;
}
