import { onlyWanted } from "./hidden";
import { useLibrary } from "./library";
import { playTracks } from "./player";
import { trackIndex } from "./profileStats";
import { useSettings } from "./settings";
import { isStreamed, sources } from "./sources";
import type { Discovery } from "./taste";
import type { Track } from "./types";

export interface WaveStyle {
  id: string;
  label: string;
  seeds: Track[];
}

export const WAVE_DISCOVERY: { id: Discovery; label: string; hint: string; fresh: number }[] = [
  { id: "familiar", label: "Familiar", hint: "~10% new", fresh: 0.1 },
  { id: "mix", label: "Balanced", hint: "Your pace", fresh: 0.4 },
  { id: "new", label: "Fresh", hint: "~70% new", fresh: 0.7 },
];

const leadArtist = (t: Track) => (t.artists?.[0]?.name ?? t.artist.split(/\s*,\s*|\s*&\s*/)[0]).trim();

function played(): Track[] {
  const lib = useLibrary.getState();
  const byId = trackIndex(lib);
  return Object.entries(lib.counts)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => byId.get(id))
    .filter((t): t is Track => !!t && isStreamed(t));
}

export function waveStyles(): WaveStyle[] {
  const groups = new Map<string, Track[]>();
  for (const t of played()) {
    const name = leadArtist(t);
    const key = name.toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  return [...groups.entries()]
    .filter(([, list]) => list.length >= 2)
    .slice(0, 6)
    .map(([id, list]) => ({ id, label: leadArtist(list[0]), seeds: list.slice(0, 3) }));
}

const shuffle = <T,>(list: T[]) => list.map((v) => ({ v, r: Math.random() })).sort((a, b) => a.r - b.r).map(({ v }) => v);

export async function playWave() {
  const { waveStyle, taste } = useSettings.getState();
  const fresh = WAVE_DISCOVERY.find((d) => d.id === taste.discovery)?.fresh ?? 0.4;
  const all = played();
  const style = waveStyles().find((s) => s.id === waveStyle);
  const seeds = style ? style.seeds : shuffle(all.slice(0, 12)).slice(0, 3);
  if (!seeds.length) return false;
  const known = new Set(all.map((t) => t.id));
  const radios = await Promise.all(seeds.map((s) => sources.radio(s.id).catch(() => [] as Track[])));
  const found = onlyWanted(radios.flat()).filter((t, i, list) => list.findIndex((x) => x.id === t.id) === i);
  const newOnes = shuffle(found.filter((t) => !known.has(t.id)));
  const loved = shuffle(onlyWanted(style ? all.filter((t) => leadArtist(t).toLowerCase() === style.id) : all.slice(0, 60)));
  const size = 40;
  const wantNew = Math.round(size * fresh);
  const picks = [...newOnes.slice(0, wantNew), ...loved.slice(0, size - Math.min(wantNew, newOnes.length))];
  const mixed = shuffle(picks).map((t) => (known.has(t.id) ? t : { ...t, recommended: true }));
  if (!mixed.length) return false;
  playTracks(mixed, 0, { shuffle: false });
  return true;
}
