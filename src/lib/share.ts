import { create } from "zustand";
import { useLibrary } from "./library";
import { playTracks, usePlayer } from "./player";
import { coverColorOf } from "./color";
import { useSettings } from "./settings";
import type { Track } from "./types";
import { API, useAccount } from "./account";

export const useShareDialog = create<{ open: { title: string; url: string; embed: string } | null; busy: boolean }>(() => ({ open: null, busy: false }));

const snapTrack = (t: Track) => ({
  id: t.id,
  kind: t.kind,
  title: t.title,
  artist: t.artist,
  album: t.album,
  duration: t.duration,
  cover: t.cover,
  explicit: t.explicit,
});

async function makeShare(snapshot: Record<string, unknown>, title: string) {
  useShareDialog.setState({ busy: true });
  try {
    const token = useAccount.getState().token;
    const res = await fetch(`${API}/shares`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(snapshot),
    });
    if (!res.ok) throw new Error();
    const r: { url: string; embed: string } = await res.json();
    useShareDialog.setState({ open: { title, url: r.url, embed: r.embed } });
  } catch {
    usePlayer.setState({ notice: "Couldn't create the share link." });
  } finally {
    useShareDialog.setState({ busy: false });
  }
}

export async function sharePlaylist(pid: string) {
  const lib = useLibrary.getState();
  const p = lib.playlists.find((x) => x.id === pid);
  if (!p) return;
  const index = new Map([...Object.values(lib.remote), ...lib.tracks].map((t) => [t.id, t]));
  const tracks = p.trackIds.map((id) => index.get(id)).filter((t): t is Track => !!t);
  const cover = p.cover ?? tracks.find((t) => t.cover)?.cover ?? null;
  const color = p.color ?? (await coverColorOf(cover?.startsWith("https://") ? cover : null, p.name));
  await makeShare(
    {
      kind: "playlist",
      title: p.name,
      description: p.description,
      owner: p.owner || useAccount.getState().me?.name || useSettings.getState().profileName || undefined,
      cover: p.cover?.startsWith("https://") ? p.cover : null,
      color,
      tracks: tracks.map(snapTrack),
    },
    p.name,
  );
}

export async function shareTrack(t: Track) {
  const color = await coverColorOf(t.cover?.startsWith("https://") ? t.cover : null, t.title);
  await makeShare({ kind: "track", title: t.title, owner: t.artist, cover: t.cover ?? null, color, tracks: [snapTrack(t)] }, t.title);
}

export function fromShare(t: SharedThing["tracks"][number]): Track | null {
  const known = useLibrary.getState().remote[t.id] ?? useLibrary.getState().tracks.find((x) => x.id === t.id);
  if (known) return known;
  if (t.kind !== "youtube" && t.kind !== "soundcloud") return null;
  return {
    id: t.id,
    kind: t.kind,
    title: t.title,
    artist: t.artist,
    album: t.album ?? "",
    albumArtist: t.artist,
    duration: t.duration,
    trackNo: null,
    year: null,
    genre: null,
    cover: t.cover ?? null,
    src: `glint-media://stream/${encodeURIComponent(t.id)}`,
    addedAt: Date.now(),
    explicit: t.explicit,
  };
}

export function initShares() {
  window.glint?.share?.onOpen(async ({ id, play }) => {
    const share: SharedThing | null = await fetch(`${API}/shares/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (!share) return void usePlayer.setState({ notice: "This share doesn't exist any more." });
    const tracks = share.tracks.map(fromShare).filter((t): t is Track => !!t);
    if (play) return playTracks(tracks, 0, { shuffle: false });
    const lib = useLibrary.getState();
    if (share.kind === "track") {
      const t = tracks[0];
      if (t && !lib.liked.includes(t.id)) lib.toggleLike(t);
      return;
    }
    const pid = lib.createPlaylist(share.title, tracks);
    lib.updatePlaylist(pid, {
      description: share.description,
      owner: share.owner,
      cover: share.cover?.startsWith("https://") ? share.cover : null,
      color: share.color?.startsWith("#") ? share.color : null,
    });
    usePlayer.setState({ notice: `Saved “${share.title}” to your library.` });
    setTimeout(() => usePlayer.getState().notice?.startsWith("Saved") && usePlayer.setState({ notice: null }), 4000);
  });
}
