import type { useLibrary } from "./library";
import type { Track } from "./types";

type Lib = ReturnType<typeof useLibrary.getState>;

export interface TopArtist {
  name: string;
  cover: string | null;
  id?: string;
  kind: Track["kind"];
  n: number;
}

const MONTH = 30 * 24 * 3600_000;

const artistKey = (t: Track) => t.kind === "glint" ? `glint:${t.artistId}` : t.artistId ?? t.artist.split(/\s*,\s*/)[0].toLowerCase();

export function listened(secs: number) {
  const m = Math.round(secs / 60);
  if (m < 60) return `${m} Min`;
  return `${Math.floor(m / 60)}H ${m % 60} Min`;
}

export const trackIndex = ({ tracks, remote }: Pick<Lib, "tracks" | "remote">) =>
  new Map<string, Track>([...Object.values(remote), ...tracks].map((t) => [t.id, t]));

export function monthStats({ plays, counts }: Pick<Lib, "plays" | "counts">, byId: Map<string, Track>) {
  const since = Date.now() - MONTH;
  const month = (plays ?? []).filter((p) => p.at >= since);
  const monthly = month.length >= 5;
  const tally = new Map<string, number>();
  if (monthly) for (const p of month) tally.set(p.id, (tally.get(p.id) ?? 0) + 1);
  else for (const [id, n] of Object.entries(counts)) tally.set(id, n);
  const ranked = [...tally.entries()]
    .map(([id, n]) => ({ t: byId.get(id), n }))
    .filter((x): x is { t: Track; n: number } => !!x.t)
    .sort((a, b) => b.n - a.n);
  const artists = new Map<string, TopArtist>();
  for (const { t, n } of ranked) {
    const k = artistKey(t);
    const a = artists.get(k);
    if (a) a.n += n;
    else artists.set(k, { name: t.kind === "glint" ? t.artist : t.artist.split(/\s*,\s*/)[0], cover: t.cover, id: t.artistId, kind: t.kind, n });
  }
  const secs = monthly
    ? month.reduce((s, p) => s + (p.secs || byId.get(p.id)?.duration || 0), 0)
    : ranked.reduce((s, { t, n }) => s + (t.duration || 0) * n, 0);
  return {
    monthly,
    tracks: ranked.slice(0, 5).map((x) => x.t),
    artists: [...artists.values()].sort((a, b) => b.n - a.n).slice(0, 5),
    secs,
  };
}

export const recentPlays = (history: Lib["history"], byId: Map<string, Track>) =>
  history
    .slice(0, 5)
    .map((h) => ({ t: byId.get(h.id), at: h.at }))
    .filter((x): x is { t: Track; at: number } => !!x.t);
