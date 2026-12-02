import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Album, Playlist, Track } from "./types";

/** An album, playlist or artist from a streaming source (or a local album), as cards show it. */
export interface CollectionRef {
  id: string;
  source: string;
  type: "artist" | "album" | "playlist";
  title: string;
  sub: string;
  cover: string | null;
  at: number;
}

export interface ImportJob {
  done: number;
  total: number;
}

interface LibraryState {
  tracks: Track[];
  playlists: Playlist[];
  liked: string[];
  /** Streamed tracks you liked, played or put in a playlist, keyed by id. */
  remote: Record<string, Track>;
  /** What you played, newest first. */
  history: { id: string; at: number }[];
  /** How often each song was played. */
  counts: Record<string, number>;
  /** Albums, playlists and artists you opened or played from, newest first ("Jump back in"). */
  recent: CollectionRef[];
  /** Albums, playlists and artists saved to your library. */
  saved: CollectionRef[];
  importing: ImportJob | null;
  recordPlay(t: Track): void;
  touch(c: Omit<CollectionRef, "at">): void;
  toggleSave(c: Omit<CollectionRef, "at">): void;
  addTracks(t: Track[]): void;
  removeTracks(ids: string[]): void;
  toggleLike(t: Track): void;
  createPlaylist(name: string, tracks?: Track[]): string;
  addToPlaylist(pid: string, tracks: Track[]): void;
  removePlaylist(pid: string): void;
  updatePlaylist(pid: string, patch: Partial<Omit<Playlist, "id" | "trackIds" | "createdAt">>): void;
  removeFromPlaylist(pid: string, trackId: string): void;
  setImporting(j: ImportJob | null): void;
}

const uid = () => Math.random().toString(36).slice(2, 10);

export const useLibrary = create<LibraryState>()(
  persist(
    (set) => ({
      tracks: [],
      playlists: [],
      liked: [],
      remote: {},
      history: [],
      counts: {},
      recent: [],
      saved: [],
      importing: null,
      recordPlay: (t) =>
        set((s) => ({
          history: [{ id: t.id, at: Date.now() }, ...s.history.filter((h) => h.id !== t.id)].slice(0, 300),
          counts: { ...s.counts, [t.id]: (s.counts[t.id] ?? 0) + 1 },
          remote: remember(s.remote, [t], true),
        })),
      touch: (c) => set((s) => ({ recent: [{ ...c, at: Date.now() }, ...s.recent.filter((r) => r.id !== c.id)].slice(0, 40) })),
      toggleSave: (c) =>
        set((s) => ({ saved: s.saved.some((r) => r.id === c.id) ? s.saved.filter((r) => r.id !== c.id) : [{ ...c, at: Date.now() }, ...s.saved] })),
      addTracks: (t) =>
        set((s) => {
          const seen = new Set(s.tracks.map((x) => x.id));
          return { tracks: [...s.tracks, ...t.filter((x) => !seen.has(x.id))] };
        }),
      removeTracks: (ids) => {
        window.glint?.removeTracks(ids);
        set((s) => ({
          tracks: s.tracks.filter((t) => !ids.includes(t.id)),
          liked: s.liked.filter((i) => !ids.includes(i)),
          playlists: s.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((i) => !ids.includes(i)) })),
        }));
      },
      toggleLike: (t) =>
        set((s) => ({
          liked: s.liked.includes(t.id) ? s.liked.filter((i) => i !== t.id) : [t.id, ...s.liked],
          remote: remember(s.remote, [t]),
        })),
      createPlaylist: (name, tracks = []) => {
        const id = uid();
        set((s) => ({ playlists: [...s.playlists, { id, name, trackIds: tracks.map((t) => t.id), createdAt: Date.now() }], remote: remember(s.remote, tracks) }));
        return id;
      },
      addToPlaylist: (pid, tracks) =>
        set((s) => ({
          remote: remember(s.remote, tracks),
          playlists: s.playlists.map((p) =>
            p.id === pid ? { ...p, trackIds: [...p.trackIds, ...tracks.map((t) => t.id).filter((i) => !p.trackIds.includes(i))] } : p,
          ),
        })),
      removePlaylist: (pid) => set((s) => ({ playlists: s.playlists.filter((p) => p.id !== pid) })),
      updatePlaylist: (pid, patch) => set((s) => ({ playlists: s.playlists.map((p) => (p.id === pid ? { ...p, ...patch } : p)) })),
      removeFromPlaylist: (pid, trackId) => set((s) => ({ playlists: s.playlists.map((p) => (p.id === pid ? { ...p, trackIds: p.trackIds.filter((i) => i !== trackId) } : p)) })),
      setImporting: (importing) => set({ importing }),
    }),
    {
      name: "glint-library",
      partialize: (s) => ({
        tracks: s.tracks.filter((t) => !t.ephemeral), playlists: s.playlists, liked: s.liked, remote: s.remote,
        history: s.history, counts: s.counts, recent: s.recent, saved: s.saved,
      }),
    },
  ),
);

const remember = (map: Record<string, Track>, ts: Track[], refresh = false) => {
  const extra = ts.filter((t) => t.kind !== "local" && t.kind !== "radio" && !t.ephemeral && (refresh || !map[t.id])).map(({ recommended: _r, ...t }) => t);
  return extra.length ? { ...map, ...Object.fromEntries(extra.map((t) => [t.id, t])) } : map;
};

/** Look up any track the library knows about: imported files plus remembered streamed tracks. */
export function useTrackIndex() {
  const tracks = useLibrary((s) => s.tracks);
  const remote = useLibrary((s) => s.remote);
  return useMemo(() => new Map<string, Track>([...Object.values(remote), ...tracks].map((t) => [t.id, t])), [tracks, remote]);
}

export function groupAlbums(tracks: Track[]): Album[] {
  const map = new Map<string, Album>();
  for (const t of tracks) {
    if (t.kind !== "local") continue;
    const key = `${t.albumArtist}::${t.album}`.toLowerCase();
    let a = map.get(key);
    if (!a) {
      a = { id: key, title: t.album, artist: t.albumArtist, cover: t.cover, year: t.year, genre: t.genre, tracks: [], addedAt: t.addedAt };
      map.set(key, a);
    }
    a.tracks.push(t);
    a.cover ??= t.cover;
    a.year ??= t.year;
    a.addedAt = Math.max(a.addedAt, t.addedAt);
  }
  for (const a of map.values()) a.tracks.sort((x, y) => (x.trackNo ?? 999) - (y.trackNo ?? 999) || x.title.localeCompare(y.title));
  return [...map.values()].sort((a, b) => b.addedAt - a.addedAt || a.title.localeCompare(b.title));
}

/** Import music: native dialog in Electron, file picker in the browser preview. */
export async function importMusic(mode: "files" | "folder") {
  const lib = useLibrary.getState();
  if (window.glint) {
    try {
      const res = await window.glint.importMusic(mode);
      lib.addTracks(res.map((r) => ({ ...r, kind: "local" as const })));
      return res.length;
    } finally {
      lib.setImporting(null);
    }
  }
  return importInBrowser(mode);
}

function importInBrowser(mode: "files" | "folder") {
  return new Promise<number>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = "audio/*";
    if (mode === "folder") input.webkitdirectory = true;
    input.onchange = () => importFiles([...(input.files ?? [])]).then(resolve);
    input.oncancel = () => resolve(0);
    input.click();
  });
}

/** Browser preview: parse File objects in the renderer. Tracks live for this session only. */
export async function importFiles(all: File[]) {
  const files = all.filter((f) => f.type.startsWith("audio/") || /\.(mp3|flac|m4a|ogg|opus|wav)$/i.test(f.name));
  const { parseBlob } = await import("music-metadata");
  const lib = useLibrary.getState();
  const out: Track[] = [];
  const covers = new Map<string, string>();
  for (let i = 0; i < files.length; i++) {
    lib.setImporting({ done: i, total: files.length });
    const f = files[i];
    try {
      const m = await parseBlob(f, { duration: true });
      const c = m.common;
      const album = c.album ?? "Unknown album";
      const albumArtist = c.albumArtist ?? c.artist ?? "Unknown artist";
      const key = `${albumArtist}::${album}`;
      let cover = covers.get(key) ?? null;
      const pic = c.picture?.[0];
      if (!cover && pic) {
        cover = URL.createObjectURL(new Blob([pic.data as BlobPart], { type: pic.format }));
        covers.set(key, cover);
      }
      out.push({
        id: `web-${f.name}-${f.size}`, kind: "local", title: c.title ?? f.name.replace(/\.[^.]+$/, ""), artist: c.artist ?? albumArtist,
        album, albumArtist, duration: m.format.duration ?? 0, trackNo: c.trackNumber ?? null, year: c.year ?? null,
        genre: c.genres?.[0] ?? null, cover, src: URL.createObjectURL(f), addedAt: Date.now(), ephemeral: true,
      });
    } catch {
      /* unreadable file: skip */
    }
  }
  lib.setImporting(null);
  lib.addTracks(out);
  return out.length;
}

// Files opened with Glint (command line / second instance), plus progress for them.
window.glint?.onImported((res) => useLibrary.getState().addTracks(res.map((r) => ({ ...r, kind: "local" as const }))));
window.glint?.onImportProgress((p) => useLibrary.getState().setImporting(p.done >= p.total ? null : p));

if (import.meta.env.DEV) (window as unknown as { __glintImport: typeof importFiles }).__glintImport = importFiles;
