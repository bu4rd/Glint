import { create } from "zustand";
import { useLibrary } from "./library";
import { useSettings } from "./settings";
import { describeTaste } from "./taste";
import { useStats, type Entry } from "./stats";
import { addToQueue, playTracks, setDuck, usePlayer } from "./player";
import { sources, toTrack } from "./sources";
import type { Track } from "./types";

type Phase = "idle" | "thinking" | "talking" | "playing";

interface DjState {
  phase: Phase;
  request: string;
  set: Track[];
  error: string | null;
}

export const useDj = create<DjState>(() => ({ phase: "idle", request: "", set: [], error: null }));

const top = (entries: Record<string, Entry> | undefined, n: number) =>
  Object.values(entries ?? {})
    .sort((a, b) => b.secs - a.secs)
    .slice(0, n);

export function topArtists(n = 12): string[] {
  const year = useStats.getState().years[String(new Date().getFullYear())];
  const fromStats = top(year?.artists, n).map((a) => a.name);
  if (fromStats.length) return fromStats;
  const lib = useLibrary.getState();
  const index = new Map([...Object.values(lib.remote), ...lib.tracks].map((t) => [t.id, t]));
  const counts = new Map<string, number>();
  for (const h of lib.history.slice(0, 200)) {
    const artist = index.get(h.id)?.artist;
    if (artist) counts.set(artist, (counts.get(artist) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name]) => name);
}

function taste(): string {
  const lib = useLibrary.getState();
  const index = new Map([...Object.values(lib.remote), ...lib.tracks].map((t) => [t.id, t]));
  const year = useStats.getState().years[String(new Date().getFullYear())];
  const recent = lib.history
    .map((h) => index.get(h.id))
    .filter((t): t is Track => !!t && t.kind !== "radio")
    .slice(0, 30)
    .map((t) => `${t.title} - ${t.artist}`);
  const favorites = top(year?.tracks, 20).map((t) => (t.sub ? `${t.name} - ${t.sub}` : t.name));
  const playlists = lib.playlists.map((p) => {
    const songs = p.trackIds
      .slice(0, 8)
      .map((id) => index.get(id))
      .filter((t): t is Track => !!t)
      .map((t) => `${t.title} - ${t.artist}`);
    return `${p.name}: ${songs.join("; ")}`;
  });
  return [
    describeTaste(useSettings.getState().taste),
    `Top artists: ${topArtists(15).join(", ") || "unknown"}`,
    favorites.length && `Most played songs: ${favorites.join("; ")}`,
    recent.length && `Recently played: ${recent.join("; ")}`,
    playlists.length && `Playlists: ${playlists.join(" | ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]/g, "");

async function find(pick: { title: string; artist: string }): Promise<Track | null> {
  try {
    const { tracks } = await sources.search(`${pick.title} ${pick.artist}`, "youtube");
    const artist = plain(pick.artist.split(/,|&| feat\.? | x /i)[0]);
    const best = tracks.find((t) => plain(t.artist).includes(artist) || artist.includes(plain(t.artist))) ?? tracks[0];
    return best ? toTrack(best) : null;
  } catch {
    return null;
  }
}

async function findAll(picks: { title: string; artist: string }[]): Promise<Track[]> {
  const found: (Track | null)[] = new Array(picks.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < picks.length) {
      const i = next++;
      found[i] = await find(picks[i]);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const seen = new Set<string>();
  return found.filter((t): t is Track => !!t && !seen.has(t.id) && !!seen.add(t.id));
}

const QUIET = 0.08;
const RECENT = "glint-dj-recent";

function recent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? "[]");
  } catch {
    return [];
  }
}

function remember(picks: { title: string; artist: string }[]) {
  const next = [...picks.map((p) => `${p.title} - ${p.artist}`), ...recent()].slice(0, 90);
  localStorage.setItem(RECENT, JSON.stringify(next));
}

function speak(audio: ArrayBuffer, still: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([audio], { type: "audio/wav" }));
    const voice = new Audio(url);
    const { volume, muted } = usePlayer.getState();
    voice.volume = muted ? 0 : Math.max(0.4, volume * volume);
    let frame = 0;
    const rise = () => {
      if (!still()) return;
      const p = voice.duration ? voice.currentTime / voice.duration : 0;
      const t = Math.max(0, (p - 0.55) / 0.45);
      setDuck(QUIET + (1 - QUIET) * t * t);
      frame = requestAnimationFrame(rise);
    };
    const done = () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(url);
      resolve();
    };
    voice.onplay = () => (frame = requestAnimationFrame(rise));
    voice.onended = done;
    voice.onerror = done;
    void voice.play().catch(done);
  });
}

let ticket = 0;

export async function askDj(request: string) {
  const text = request.trim();
  const dj = window.glint?.dj;
  if (!text || !dj) return;
  const mine = ++ticket;
  const still = () => mine === ticket;
  setDuck(1);
  useDj.setState({ phase: "thinking", request: text, error: null });
  try {
    const plan = await dj.plan(text, taste(), recent().join("; "));
    if (!still()) return;
    remember(plan.picks);
    const voice = dj.voice(plan.intro, useSettings.getState().djVoice).catch(() => null);
    const opening = await findAll(plan.picks.slice(0, 3));
    if (!still()) return;
    if (!opening.length) throw new Error("The DJ couldn't find those songs. Try another vibe.");
    const audio = await voice;
    if (!still()) return;
    setDuck(audio ? QUIET : 1);
    playTracks(opening, 0);
    useDj.setState({ set: opening, phase: audio ? "talking" : "playing" });
    void findAll(plan.picks.slice(3)).then((rest) => {
      if (!still()) return;
      const have = new Set(useDj.getState().set.map((t) => t.id));
      const fresh = rest.filter((t) => !have.has(t.id));
      fresh.forEach(addToQueue);
      useDj.setState((s) => ({ set: [...s.set, ...fresh] }));
    });
    if (audio) await speak(audio, still);
    if (!still()) return;
    setDuck(1);
    useDj.setState({ phase: "playing" });
  } catch (e) {
    if (!still()) return;
    setDuck(1);
    useDj.setState({ phase: "idle", error: e instanceof Error ? e.message : String(e) });
  }
}
