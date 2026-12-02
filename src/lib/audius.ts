import { useEffect, useState } from "react";
import type { Track } from "./types";

/** Audius public API (https://docs.audius.org). No key needed; app_name identifies the client. */
const API = "https://api.audius.co/v1";
const APP = "glint";

type Art = Partial<Record<"150x150" | "480x480" | "1000x1000", string>> | null;

interface ATrack {
  id: string;
  title: string;
  duration: number;
  genre: string;
  mood: string | null;
  play_count: number;
  favorite_count: number;
  release_date: string | null;
  permalink: string;
  is_streamable: boolean;
  artwork: Art;
  user: AUser;
  access?: { stream: boolean };
}

interface AUser {
  id: string;
  name: string;
  handle: string;
  follower_count: number;
  track_count: number;
  bio: string | null;
  is_verified: boolean;
  profile_picture: Art;
  cover_photo: Partial<Record<"640x" | "2000x", string>> | null;
}

interface APlaylist {
  id: string;
  playlist_name: string;
  description: string | null;
  is_album: boolean;
  track_count: number;
  favorite_count: number;
  total_play_count: number;
  artwork: Art;
  user: AUser;
  permalink: string;
}

export interface Artist {
  id: string;
  name: string;
  handle: string;
  followers: number;
  tracks: number;
  bio: string;
  verified: boolean;
  avatar: string | null;
  banner: string | null;
}

export interface AudiusPlaylist {
  id: string;
  title: string;
  description: string;
  isAlbum: boolean;
  count: number;
  plays: number;
  cover: string | null;
  owner: Artist;
  url: string;
}

async function get<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
  const q = new URLSearchParams({ app_name: APP, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  const r = await fetch(`${API}${path}?${q}`);
  if (!r.ok) throw new Error(`Audius ${r.status}`);
  return ((await r.json()) as { data: T }).data;
}

const art = (a: Art, size: "480x480" | "1000x1000" = "480x480") => a?.[size] ?? a?.["480x480"] ?? a?.["150x150"] ?? null;

/** Audius titles often repeat the artist ("Artist - Title"); drop that for display and lyric lookup. */
function cleanTitle(title: string, artist: string) {
  const prefix = `${artist} - `;
  return title.toLowerCase().startsWith(prefix.toLowerCase()) ? title.slice(prefix.length) : title;
}

export function toTrack(t: ATrack, album = "Audius"): Track {
  return {
    id: `audius-${t.id}`,
    kind: "audius",
    title: cleanTitle(t.title, t.user.name),
    artist: t.user.name,
    album,
    albumArtist: t.user.name,
    duration: t.duration,
    trackNo: null,
    year: t.release_date ? new Date(t.release_date).getFullYear() : null,
    genre: t.genre || null,
    cover: art(t.artwork),
    src: `${API}/tracks/${t.id}/stream?app_name=${APP}`,
    addedAt: 0,
    permalink: `https://audius.co${t.permalink}`,
    artistId: t.user.id,
  };
}

const toArtist = (u: AUser): Artist => ({
  id: u.id, name: u.name, handle: u.handle, followers: u.follower_count, tracks: u.track_count, bio: u.bio ?? "",
  verified: u.is_verified, avatar: art(u.profile_picture), banner: u.cover_photo?.["2000x"] ?? u.cover_photo?.["640x"] ?? null,
});

const toPlaylist = (p: APlaylist): AudiusPlaylist => ({
  id: p.id, title: p.playlist_name, description: p.description ?? "", isAlbum: p.is_album, count: p.track_count,
  plays: p.total_play_count, cover: art(p.artwork), owner: toArtist(p.user), url: `https://audius.co${p.permalink}`,
});

const playable = (ts: ATrack[]) => ts.filter((t) => t.is_streamable !== false && t.access?.stream !== false);

export type Period = "week" | "month" | "allTime";

export const audius = {
  trending: (time: Period = "week", genre?: string) =>
    get<ATrack[]>("/tracks/trending", { time, limit: 50, ...(genre ? { genre } : {}) }).then((t) => playable(t).map((x) => toTrack(x, "Trending"))),
  trendingPlaylists: (time: Period = "week") => get<APlaylist[]>("/playlists/trending", { time, limit: 24 }).then((p) => p.filter((x) => x.track_count > 0).map(toPlaylist)),
  playlistTracks: (p: AudiusPlaylist) => get<ATrack[]>(`/playlists/${p.id}/tracks`).then((t) => playable(t).map((x) => toTrack(x, p.title))),
  artistTracks: (a: Artist) => get<ATrack[]>(`/users/${a.id}/tracks`, { sort: "plays", limit: 50 }).then((t) => playable(t).map((x) => toTrack(x, a.name))),
  search: async (query: string) => {
    const [tracks, artists, playlists] = await Promise.all([
      get<ATrack[]>("/tracks/search", { query, limit: 30 }).catch(() => []),
      get<AUser[]>("/users/search", { query, limit: 8 }).catch(() => []),
      get<APlaylist[]>("/playlists/search", { query, limit: 12 }).catch(() => []),
    ]);
    return {
      tracks: playable(tracks).map((t) => toTrack(t, "Search")),
      artists: artists.map(toArtist),
      playlists: playlists.filter((p) => p.track_count > 0).map(toPlaylist),
    };
  },
};

const cache = new Map<string, Promise<unknown>>();

/** Small cached async hook: key changes refetch, same key reuses the in-flight/finished request. */
export function useAudius<T>(key: string | null, fn: () => Promise<T>) {
  const [state, setState] = useState<{ key: string | null; data: T | null; error: boolean }>({ key: null, data: null, error: false });
  useEffect(() => {
    if (!key) return setState({ key: null, data: null, error: false });
    let alive = true;
    setState((s) => (s.key === key ? s : { key, data: null, error: false }));
    let p = cache.get(key) as Promise<T> | undefined;
    if (!p) {
      p = fn();
      cache.set(key, p);
      p.catch(() => cache.delete(key));
      setTimeout(() => cache.delete(key), 5 * 60_000);
    }
    p.then((data) => alive && setState({ key, data, error: false }), () => alive && setState({ key, data: null, error: true }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data: state.key === key ? state.data : null, error: state.key === key && state.error, loading: !!key && state.key === key && !state.data && !state.error };
}

export const fmtCount = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
