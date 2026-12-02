import { create } from "zustand";
import { useLibrary } from "./library";
import { playTracks, usePlayer } from "./player";
import { coverColorOf } from "./color";
import { useSettings } from "./settings";
import type { Track } from "./types";

/** The share popup: what's being shared and its links. */
export const useShareDialog = create<{ open: { title: string; url: string; embed: string } | null; busy: boolean }>(() => ({ open: null, busy: false }));

const snapTrack = (t: Track) => ({ id: t.id, kind: t.kind, title: t.title, artist: t.artist, album: t.album, duration: t.duration, cover: t.cover, explicit: t.explicit });

async function makeShare(snapshot: Record<string, unknown>, title: string) {
  const bridge = window.glint?.share;
  if (!bridge) return;
  useShareDialog.setState({ busy: true });
  try {
    const r = await bridge.create(snapshot);
    useShareDialog.setState({ open: { title, url: r.url, embed: r.embed } });
  } catch {
    usePlayer.setState({ notice: "Couldn't create the share link." });
  } finally {
    useShareDialog.setState({ busy: false });
  }
}

/** Share one of your playlists: its cover, title, owner and colour. */
export async function sharePlaylist(pid: string) {
  const lib = useLibrary.getState();
  const p = lib.playlists.find((x) => x.id === pid);
  if (!p) return;
  const index = new Map([...Object.values(lib.remote), ...lib.tracks].map((t) => [t.id, t]));
  const tracks = p.trackIds.map((id) => index.get(id)).filter((t): t is Track => !!t);
  const cover = p.cover ?? tracks.find((t) => t.cover)?.cover ?? null;
  const color = p.color ?? (await coverColorOf(cover?.startsWith("https://") ? cover : null, p.name));
  await makeShare(
    // only what a link preview can carry: cover, title, owner, colour (no custom fonts / banner)
    { kind: "playlist", title: p.name, description: p.description, owner: p.owner || useSettings.getState().profileName || undefined, cover: p.cover ?? null, color, tracks: tracks.map(snapTrack) },
    p.name,
  );
}

/** Share a song (a card with its cover and a preview). */
export async function shareTrack(t: Track) {
  const color = await coverColorOf(t.cover?.startsWith("https://") ? t.cover : null, t.title);
  await makeShare({ kind: "track", title: t.title, owner: t.artist, cover: t.cover ?? null, color, tracks: [snapTrack(t)] }, t.title);
}

/** A song from a share page, as a playable track. */
function fromShare(t: SharedThing["tracks"][number]): Track | null {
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

/** "Save on Glint" / "Play on Glint" clicked on a share page. */
export function initShares() {
  window.glint?.share?.onOpen(({ share, play }) => {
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
      cover: share.cover?.startsWith("glint-media://") || share.cover?.startsWith("https://") ? share.cover : null,
      color: share.color?.startsWith("#") ? share.color : null,
    });
    usePlayer.setState({ notice: `Saved “${share.title}” to your library.` });
    setTimeout(() => usePlayer.getState().notice?.startsWith("Saved") && usePlayer.setState({ notice: null }), 4000);
  });
}
