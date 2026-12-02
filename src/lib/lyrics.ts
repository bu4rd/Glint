import { useEffect, useState } from "react";
import type { Track } from "./types";
import { useSettings } from "./settings";
import { alignToVideo } from "./align";

export interface Line { time: number; text: string }
/** `estimated`: the words had no timings, Glint spread them over the song. */
/** `shift`: seconds the lines were started later to match a longer version (video intro). */
/** `aligned`: a longer music video was lined up with the plain song by ear (true), or that failed (false). */
export type Lyrics = { synced: true; lines: Line[]; estimated?: boolean; source?: string; shift?: number; aligned?: boolean } | { synced: false; text: string; source?: string } | null;

export function parseLrc(lrc: string): Line[] {
  const out: Line[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, "").replace(/<[^>]*>/g, "").trim();
    for (const s of stamps) out.push({ time: Number(s[1]) * 60 + Number(s[2]), text });
  }
  return out.sort((a, b) => a.time - b.time);
}

const memo = new Map<string, Lyrics>();

/** Lyrics found before, kept on this computer ("lyricscache:<song>", newest 400). */
const DISK = "lyricscache:";
function fromDisk(id: string): Lyrics | undefined {
  try {
    const raw = localStorage.getItem(DISK + id);
    return raw ? (JSON.parse(raw) as Lyrics) : undefined;
  } catch {
    return undefined;
  }
}
function toDisk(id: string, l: Lyrics) {
  try {
    localStorage.setItem(DISK + id, JSON.stringify(l));
    const keys = JSON.parse(localStorage.getItem("lyricscache") ?? "[]") as string[];
    const next = [id, ...keys.filter((k) => k !== id)];
    for (const old of next.slice(400)) localStorage.removeItem(DISK + old);
    localStorage.setItem("lyricscache", JSON.stringify(next.slice(0, 400)));
  } catch {
    /* full: skip */
  }
}
export function forgetLyricsCache() {
  const keys = JSON.parse(localStorage.getItem("lyricscache") ?? "[]") as string[];
  for (const k of keys) localStorage.removeItem(DISK + k);
  localStorage.removeItem("lyricscache");
  memo.clear();
}

/**
 * What to look a song up as: streamed uploads are often titled "Artist - Title (Official Video)",
 * remasters and edits carry tails like "(Digital Remaster)" or "(Slowed)".
 */
export function lookupName(t: Pick<Track, "title" | "artist" | "kind">) {
  let title = t.title;
  let artist = t.artist.split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?)\s*/i)[0].trim();
  const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(title);
  if (dash && t.kind !== "local") {
    artist = dash[1].split(/\s*(?:,|&)\s*/)[0].trim();
    title = dash[2];
  }
  // slowed / sped-up / nightcore edits: same words, different timing
  const altered = /slowed|sped|speed up|nightcore|reverb|8d|daycore/i.test(title);
  title =
    title
      .replace(/\s*[([][^)\]]*[)\]]/g, "")
      .replace(/\s+(feat|ft)\.?\s.*$/i, "")
      .replace(/\s*[|/].*$/, "")
      .trim() || t.title;
  return { title, artist, altered };
}

async function load(t: Track, online: boolean): Promise<Lyrics> {
  if (t.kind === "radio") return null;
  if (window.glint && t.path) {
    const lrc = await window.glint.localLyrics(t.id).catch(() => null);
    if (lrc) {
      const lines = parseLrc(lrc);
      if (lines.length) return { synced: true, lines };
    }
  }
  if (!online) return null;
  const { title, artist, altered } = lookupName(t);
  type Found = { id?: number; syncedLyrics?: string | null; plainLyrics?: string | null; duration?: number };
  // versions you reported as wrong for this song are skipped
  const skip = new Set(reported(t.id));
  const ok = (x: Found | null | undefined): x is Found => !!x && !skip.has(`lrclib:${x.id}`);

  /**
   * Timed lines for this track. A slowed / sped-up edit is the original played at another speed,
   * so the original's timings stretched by (edit length / original length) line up again.
   * Words without timings get them spread over the song, so they still scroll and light up.
   */
  const fit = (j: Found | null | undefined): Lyrics => {
    if (!j) return null;
    const source = j.id ? `lrclib:${j.id}` : "lrclib";
    if (j.syncedLyrics) {
      const lines = parseLrc(j.syncedLyrics);
      if (!lines.length) return null;
      const k = altered && j.duration && t.duration ? t.duration / j.duration : 1;
      if (k !== 1) return { synced: true, source, lines: lines.map((l) => ({ ...l, time: l.time * k })) };
      // A longer version (a music video with talking or a scene before the song): the lyrics are
      // timed to the song, so start them later by the extra length for now; useLyrics then lines
      // them up with the video itself (align.ts), which also handles breaks in the middle.
      const extra = !altered && j.duration && t.duration ? t.duration - j.duration : 0;
      if (extra >= 2.5 && extra <= 120) return { synced: true, source, shift: Math.round(extra * 10) / 10, lines: lines.map((l) => ({ ...l, time: l.time + extra })) };
      return { synced: true, source, lines };
    }
    const spreadOut = j.plainLyrics ? spread(j.plainLyrics, t.duration) : null;
    return spreadOut ? { ...spreadOut, source } : null;
  };

  // LRCLIB: the exact match (album and length help) and a looser search, together
  const q = new URLSearchParams({ track_name: title, artist_name: artist });
  if (t.album && t.kind === "local") q.set("album_name", t.album);
  if (t.duration && !altered) q.set("duration", String(Math.round(t.duration)));
  const [exact, list] = await Promise.all([
    fetch(`https://lrclib.net/api/get?${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<Found | null>,
    fetch(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []) as Promise<Found[]>,
  ]);

  // Synced versions of the right length. People upload these by hand and some start a few
  // seconds off, so take the one most of them agree on: the median start of the first line.
  const all = [exact, ...list].filter(ok).filter((x) => x.syncedLyrics);
  // The song's real length is what most versions say (one upload can carry a wrong length).
  // If what's playing is clearly longer (a music video with an intro), every version is timed
  // to the song: use them all, and start the lines later by the difference (see fit).
  const lengths = all.map((x) => x.duration ?? 0).filter((d) => d > 0).sort((a, b) => a - b);
  const songLength = lengths[Math.floor(lengths.length / 2)] ?? 0;
  const longerVersion = !altered && !!t.duration && !!songLength && t.duration - songLength >= 2.5 && t.duration - songLength <= 120;
  const near = (x: Found) => longerVersion || !t.duration || altered || !x.duration || Math.abs(x.duration - t.duration) < 6;
  const synced = all.filter(near).length ? all.filter(near) : all;
  if (longerVersion) for (const x of synced) x.duration = songLength;
  if (synced.length) {
    const start = (x: Found) => parseLrc(x.syncedLyrics!).find((l) => l.text)?.time ?? 0;
    const starts = synced.map(start).sort((a, b) => a - b);
    const median = starts[Math.floor(starts.length / 2)];
    const best = [...synced].sort((a, b) => Math.abs(start(a) - median) - Math.abs(start(b) - median))[0];
    // the exact match wins when it agrees with the others
    return fit(ok(exact) && exact.syncedLyrics && Math.abs(start(exact) - median) < 1.5 ? exact : best);
  }
  if (ok(exact) && exact.plainLyrics) return fit(exact);
  const plain = list.filter(ok).find((x) => x.plainLyrics);
  if (plain) return fit(plain);

  // Genius: the words only, for songs LRCLIB doesn't know
  if (skip.has("genius")) return null;
  const text = await window.glint?.geniusLyrics(title, artist).catch(() => null);
  const g = text ? spread(text, t.duration) : null;
  return g ? { ...g, source: "genius" } : null;
}

// ---- reports and timing fixes, kept per song

const REPORTS = "glint-lyrics-reports";
const OFFSETS = "glint-lyrics-offsets";
const readJson = <T,>(k: string, d: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) ?? "") as T) ?? d;
  } catch {
    return d;
  }
};

/** Lyrics versions you flagged as wrong for a song (skipped next time). */
export const reported = (trackId: string) => readJson<Record<string, string[]>>(REPORTS, {})[trackId] ?? [];

export type ReportReason = "wrong-song" | "wrong-words" | "out-of-sync";

/**
 * Report lyrics: "Wrong song" / "Wrong words" skip this version and look for another one;
 * "Out of sync" keeps them and opens the timing controls. Reports are kept with the song.
 */
export function reportLyrics(trackId: string, source: string | undefined, reason: ReportReason, detail: string) {
  const all = readJson<Record<string, string[]>>(REPORTS, {});
  if (reason !== "out-of-sync" && source) all[trackId] = [...new Set([...(all[trackId] ?? []), source])];
  localStorage.setItem(REPORTS, JSON.stringify(all));
  const log = readJson<{ trackId: string; source?: string; reason: ReportReason; detail: string; at: number }[]>("glint-lyrics-report-log", []);
  log.push({ trackId, source, reason, detail: detail.slice(0, 300), at: Date.now() });
  localStorage.setItem("glint-lyrics-report-log", JSON.stringify(log.slice(-200)));
  if (reason !== "out-of-sync") {
    memo.delete(trackId);
    localStorage.removeItem("lyricscache:" + trackId);
    window.dispatchEvent(new CustomEvent("glint-lyrics-reload", { detail: trackId }));
  }
}

/** Seconds to shift a song's lyrics by (+ = later), set with the timing controls. */
export const lyricsOffset = (trackId: string) => readJson<Record<string, number>>(OFFSETS, {})[trackId] ?? 0;
export function setLyricsOffset(trackId: string, seconds: number) {
  const all = readJson<Record<string, number>>(OFFSETS, {});
  if (Math.abs(seconds) < 0.05) delete all[trackId];
  else all[trackId] = Math.round(seconds * 10) / 10;
  localStorage.setItem(OFFSETS, JSON.stringify(all));
  window.dispatchEvent(new CustomEvent("glint-lyrics-offset", { detail: trackId }));
}

/**
 * Give untimed lyrics timings: the sung lines spread over the song (from a short intro to just
 * before the end), longer lines getting more time. Section labels ("[Chorus]") become breaks.
 */
function spread(text: string, duration: number): Lyrics {
  const raw = text.split("\n").map((l) => l.trim());
  const sung = raw.filter((l) => l && !/^\[.*\]$/.test(l));
  if (!duration || sung.length < 2) return { synced: false, text };
  const start = Math.min(12, duration * 0.08);
  const end = duration * 0.94;
  const weight = (l: string) => 1.2 + Math.min(l.length, 60) / 20;
  const total = sung.reduce((s, l) => s + weight(l), 0);
  const lines: Line[] = [];
  let at = start;
  for (const l of sung) {
    lines.push({ time: at, text: l });
    at += ((end - start) * weight(l)) / total;
  }
  return { synced: true, lines, estimated: true };
}

export function useLyrics(t: Track | null) {
  const online = useSettings((s) => s.onlineLyrics);
  const [state, setState] = useState<{ id: string | null; lyrics: Lyrics; loading: boolean }>({ id: null, lyrics: null, loading: false });
  const id = t && t.kind !== "radio" ? t.id : null;
  // a report ("wrong song / words") asks for another version
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent<string>).detail === id && setReload((n) => n + 1);
    window.addEventListener("glint-lyrics-reload", on);
    return () => window.removeEventListener("glint-lyrics-reload", on);
  }, [id]);
  useEffect(() => {
    if (!t || !id) return setState({ id: null, lyrics: null, loading: false });
    let alive = true;
    // a music video longer than the song: line the words up with the video, then show them
    const refine = (l: Lyrics) => {
      if (!l?.synced || !l.shift || l.aligned !== undefined || t.kind !== "youtube" || !online) return;
      const shift = l.shift;
      const { title, artist } = lookupName(t);
      const song = l.lines.map((x) => ({ ...x, time: x.time - shift }));
      void alignToVideo(t.id, title, artist, t.duration - shift, song).then((placed) => {
        const first = song.findIndex((x) => x.text);
        const next: Lyrics = placed
          ? { ...l, lines: placed, aligned: true, shift: first >= 0 ? Math.max(0, placed[first].time - song[first].time) : shift }
          : { ...l, aligned: false };
        memo.set(id, next);
        toDisk(id, next);
        if (alive) setState({ id, lyrics: next, loading: false });
      });
    };
    if (memo.has(id)) {
      setState({ id, lyrics: memo.get(id)!, loading: false });
      refine(memo.get(id)!);
      return () => void (alive = false);
    }
    const saved = reload ? undefined : fromDisk(id);
    if (saved !== undefined && saved !== null) {
      memo.set(id, saved);
      setState({ id, lyrics: saved, loading: false });
      refine(saved);
      return () => void (alive = false);
    }
    setState({ id, lyrics: null, loading: true });
    load(t, online)
      .catch(() => null)
      .then((l) => {
        memo.set(id, l);
        if (l) toDisk(id, l);
        if (alive) setState({ id, lyrics: l, loading: false });
        refine(l);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, online, reload]);
  return state;
}
