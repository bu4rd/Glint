import { json, syncRequest, useAccount } from "./account";
import { useLibrary, type CollectionRef } from "./library";
import type { Playlist, Track } from "./types";

interface Synced {
  playlists: Playlist[];
  liked: string[];
  saved: CollectionRef[];
  tracks: Record<string, Track>;
}

interface Meta {
  at: number;
  dirty: boolean;
  owner: string | null;
}

const KEY = "glint-library-sync";
const PULL_EVERY = 5 * 60_000;

const readMeta = (): Meta => ({ at: 0, dirty: false, owner: null, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") });
const writeMeta = (patch: Partial<Meta>) => localStorage.setItem(KEY, JSON.stringify({ ...readMeta(), ...patch }));

let applying = false;
let pushTimer = 0;
let busy: Promise<void> | null = null;

function snapshot(): Synced {
  const s = useLibrary.getState();
  const byId = new Map(s.tracks.map((t) => [t.id, t]));
  const ids = new Set([...s.liked, ...s.playlists.flatMap((p) => p.trackIds)]);
  const tracks: Record<string, Track> = {};
  for (const id of ids) {
    const t = s.remote[id] ?? byId.get(id);
    if (t && t.kind !== "local" && t.kind !== "radio") tracks[id] = t;
  }
  return { playlists: s.playlists.filter((p) => !p.mix), liked: s.liked, saved: s.saved, tracks };
}

const unique = (ids: string[]) => [...new Set(ids)];

function merge(mine: Synced, theirs: Synced): Synced {
  const lists = new Map(theirs.playlists.map((p) => [p.id, p]));
  for (const p of mine.playlists) {
    const other = lists.get(p.id);
    lists.set(p.id, other ? { ...other, trackIds: unique([...other.trackIds, ...p.trackIds]) } : p);
  }
  const saved = new Map(theirs.saved.map((r) => [r.id, r]));
  for (const r of mine.saved) if (!saved.has(r.id)) saved.set(r.id, r);
  return {
    playlists: [...lists.values()],
    liked: unique([...theirs.liked, ...mine.liked]),
    saved: [...saved.values()],
    tracks: { ...theirs.tracks, ...mine.tracks },
  };
}

function apply(data: Synced) {
  applying = true;
  useLibrary.setState((s) => ({
    playlists: [...data.playlists, ...s.playlists.filter((p) => p.mix && !data.playlists.some((q) => q.id === p.id))],
    liked: data.liked,
    saved: data.saved,
    remote: { ...s.remote, ...data.tracks },
  }));
  applying = false;
}

async function push() {
  const at = Date.now();
  await syncRequest("/me/library", json("PUT", { library: snapshot(), at }));
  writeMeta({ at, dirty: false, owner: useAccount.getState().me?.handle ?? null });
}

async function pull() {
  const me = useAccount.getState().me;
  if (!me) return;
  const meta = readMeta();
  const fresh = meta.owner !== me.handle;
  const remote = await syncRequest<{ library: Synced | null; at: number }>("/me/library");
  if (!remote.library) return push();
  if (fresh || meta.dirty) {
    apply(merge(snapshot(), remote.library));
    return push();
  }
  if (remote.at > meta.at) {
    apply(remote.library);
    writeMeta({ at: remote.at, owner: me.handle });
  }
}

export function syncLibrary() {
  if (!useAccount.getState().token || busy) return busy ?? Promise.resolve();
  busy = pull()
    .catch(() => {})
    .finally(() => (busy = null));
  return busy;
}

function schedulePush() {
  writeMeta({ dirty: true });
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    if (!useAccount.getState().token) return;
    void (busy ?? Promise.resolve()).then(() => push().catch(() => {}));
  }, 3000);
}

export function initLibrarySync() {
  useLibrary.subscribe((s, prev) => {
    if (applying || (s.playlists === prev.playlists && s.liked === prev.liked && s.saved === prev.saved)) return;
    schedulePush();
  });
  useAccount.subscribe((s, prev) => s.token !== prev.token && s.token && void syncLibrary());
  document.addEventListener("visibilitychange", () => !document.hidden && void syncLibrary());
  window.setInterval(() => !document.hidden && void syncLibrary(), PULL_EVERY);
  void syncLibrary();
}
