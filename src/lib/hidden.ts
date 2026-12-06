import { useSettings } from "./settings";
import type { Track } from "./types";

export const artistNames = (t: Pick<Track, "artist" | "artists">) =>
  (t.artists?.length ? t.artists.map((a) => a.name) : t.artist.split(/\s*,\s*|\s*&\s*/)).map((a) => a.trim().toLowerCase()).filter(Boolean);

export function wanted(t: Pick<Track, "id" | "artist" | "artists">) {
  const { hiddenSongs, hiddenArtists } = useSettings.getState();
  return !hiddenSongs.includes(t.id) && !artistNames(t).some((a) => hiddenArtists.includes(a));
}

export const onlyWanted = <T extends Pick<Track, "id" | "artist" | "artists">>(list: T[]) => list.filter(wanted);

export function hideSong(t: Track) {
  const s = useSettings.getState();
  s.set({ hiddenSongs: [...new Set([...s.hiddenSongs, t.id])].slice(-2000) });
}

export function hideArtist(name: string) {
  const s = useSettings.getState();
  s.set({ hiddenArtists: [...new Set([...s.hiddenArtists, name.toLowerCase()])] });
}
