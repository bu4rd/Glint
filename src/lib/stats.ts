import { create } from "zustand";
import { persist } from "zustand/middleware";
import { usePlayer, usePlayhead } from "./player";
import type { Track } from "./types";

interface Tally {
  plays: number;
  secs: number;
}

export interface Entry extends Tally {
  name: string;
  sub?: string;
  id?: string;
  cover?: string | null;
}

export interface YearStats {
  secs: number;
  plays: number;
  since: number;
  tracks: Record<string, Entry>;
  artists: Record<string, Entry>;
  albums: Record<string, Entry>;
  days: Record<string, number>;
  hours: number[];
}

const QUALIFY = 30;
const FLUSH_EVERY = 20_000;

export const useStats = create<{ years: Record<string, YearStats> }>()(persist(() => ({ years: {} }), { name: "glint-stats" }));

const blank = (): YearStats => ({ secs: 0, plays: 0, since: Date.now(), tracks: {}, artists: {}, albums: {}, days: {}, hours: Array(24).fill(0) });

type Pending = { t: Track; secs: number; plays: number };
let pending = new Map<string, Pending>();
let session = { id: "", secs: 0, counted: false };

function add(t: Track, secs: number) {
  if (session.id !== t.id) session = { id: t.id, secs: 0, counted: false };
  session.secs += secs;
  const play = !session.counted && session.secs >= QUALIFY ? 1 : 0;
  if (play) session.counted = true;
  const p = pending.get(t.id) ?? { t, secs: 0, plays: 0 };
  p.secs += secs;
  p.plays += play;
  pending.set(t.id, p);
}

function bump(map: Record<string, Entry>, key: string, meta: Omit<Entry, keyof Tally>, { secs, plays }: Tally) {
  const cur = map[key];
  map[key] = { ...cur, ...meta, plays: (cur?.plays ?? 0) + plays, secs: (cur?.secs ?? 0) + secs };
}

const pad = (n: number) => String(n).padStart(2, "0");

function flush() {
  if (!pending.size) return;
  const items = [...pending.values()];
  pending = new Map();
  const now = new Date();
  const year = String(now.getFullYear());
  const day = `${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  useStats.setState((s) => {
    const old = s.years[year] ?? blank();
    const y: YearStats = { ...old, tracks: { ...old.tracks }, artists: { ...old.artists }, albums: { ...old.albums }, days: { ...old.days }, hours: [...old.hours] };
    for (const { t, secs, plays } of items) {
      const tally = { secs: Math.round(secs), plays };
      y.secs += tally.secs;
      y.plays += plays;
      y.days[day] = (y.days[day] ?? 0) + tally.secs;
      y.hours[now.getHours()] += tally.secs;
      bump(y.tracks, t.id, { name: t.title, sub: t.artist, cover: t.cover }, tally);
      const artist = t.artists?.[0] ?? { id: t.artistId ?? null, name: t.artist.split(/\s*,\s*/)[0] };
      if (artist.name) bump(y.artists, artist.id ?? artist.name.toLowerCase(), { name: artist.name, id: artist.id ?? undefined, cover: t.cover }, tally);
      if (t.album) bump(y.albums, t.albumId ?? `${t.album}|${t.artist}`.toLowerCase(), { name: t.album, sub: t.albumArtist || t.artist, id: t.albumId, cover: t.cover }, tally);
    }
    return { years: { ...s.years, [year]: y } };
  });
}

export function startStats() {
  let last = usePlayhead.getState().time;
  let lastId = usePlayer.getState().current()?.id;
  const stop = usePlayhead.subscribe(({ time }) => {
    const p = usePlayer.getState();
    const t = p.current();
    const delta = time - last;
    last = time;
    if (t?.id !== lastId) {
      lastId = t?.id;
      return;
    }
    if (!t || t.kind === "radio" || !p.playing) return;
    if (delta < -5 && time < 3) session = { id: "", secs: 0, counted: false };
    if (delta > 0 && delta < 2) add(t, delta);
  });
  const timer = setInterval(flush, FLUSH_EVERY);
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", flush);
  return () => {
    stop();
    clearInterval(timer);
    window.removeEventListener("pagehide", flush);
    window.removeEventListener("beforeunload", flush);
    flush();
  };
}
