import { go } from "./settings";
import { groupAlbums, useLibrary, type CollectionRef } from "./library";
import { playTracks } from "./player";
import { sources, toTrack, warm } from "./sources";
import type { Track } from "./types";

export type Ref = Omit<CollectionRef, "at">;

export const refOf = (p: RemoteItem): Ref => ({ id: p.id, source: p.source, type: p.type, title: p.title, sub: p.sub, cover: p.cover });

/** Open an album, playlist or artist card, wherever it comes from. */
export function openRef(r: Ref) {
  if (r.source === "local") go({ page: "album", id: r.id });
  else if (r.source === "glint") go({ page: "playlist", id: r.id });
  else go({ page: "item", id: r.id, ref: r });
}

/** Hovering a card: load its page now, so it's there when you click. */
export function warmRef(r: Pick<Ref, "id" | "source">) {
  if (r.source === "youtube" || r.source === "soundcloud") warm(`page:${r.id}`, () => sources.page(r.id));
}

/** The songs of a card: your files and playlists right away, streamed pages fetched. */
export async function tracksOf(r: Ref): Promise<Track[]> {
  const lib = useLibrary.getState();
  if (r.source === "local") return groupAlbums(lib.tracks).find((a) => a.id === r.id)?.tracks ?? [];
  if (r.source === "glint") {
    const index = new Map([...Object.values(lib.remote), ...lib.tracks].map((t) => [t.id, t]));
    return (lib.playlists.find((p) => p.id === r.id)?.trackIds ?? []).map((id) => index.get(id)).filter((t): t is Track => !!t);
  }
  const page = await sources.page(r.id);
  return page.tracks.map(toTrack);
}

export async function playRef(r: Ref, shuffle = false) {
  const ts = await tracksOf(r);
  if (!ts.length) return;
  useLibrary.getState().touch(r);
  playTracks(ts, 0, { shuffle });
}
