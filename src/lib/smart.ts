import type { Track } from "./types";
import { audius } from "./audius";
import { sources } from "./sources";
import { useLibrary } from "./library";

/**
 * Smart shuffle: a shuffle that knows what you're listening to.
 * - Orders the queue so each song flows from the one before it (shared genre/artist/era),
 *   while avoiding the same artist twice in a row and songs you heard recently.
 * - Mixes in recommended songs similar to what's playing, and keeps the queue topped up.
 */

const HISTORY_KEY = "glint-history";
const recent: string[] = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");

export function rememberPlayed(id: string) {
  const i = recent.indexOf(id);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(id);
  recent.length = Math.min(recent.length, 150);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(recent));
}

/** Broad genre family: "Electronic - Techno" → "electronic", "Hip-Hop/Rap" → "hip-hop/rap". */
export const genreFamily = (g: string | null | undefined) => (g ?? "").split(" - ")[0].split(",")[0].trim().toLowerCase();

const artistKey = (t: Track) => (t.artistId ?? t.artist).toLowerCase();

/** How well `b` follows `a` (higher = better flow). */
export function similarity(a: Track, b: Track) {
  let s = 0;
  const ga = genreFamily(a.genre), gb = genreFamily(b.genre);
  if (ga && ga === gb) s += 3;
  else if (ga && gb && (ga.includes(gb) || gb.includes(ga))) s += 1.5;
  if (artistKey(a) === artistKey(b)) s += 1.5;
  if (a.album && a.album === b.album && a.kind === "local") s += 1;
  if (a.year && b.year && Math.abs(a.year - b.year) <= 3) s += 0.5;
  if (a.duration && b.duration && Math.abs(a.duration - b.duration) < 90) s += 0.3;
  return s;
}

function freshness(t: Track) {
  const i = recent.indexOf(t.id);
  return i < 0 ? 0 : i < 10 ? -4 : i < 40 ? -2 : -0.5;
}

/** Greedy "next best song" ordering with randomness, starting after `first`. */
export function smartOrder(first: Track, rest: Track[]): Track[] {
  const pool = rest.filter((t) => t.id !== first.id);
  const out = [first];
  let prev = first;
  while (pool.length) {
    let best = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const t = pool[i];
      const score = similarity(prev, t) * 0.8 + Math.random() * 3 + freshness(t) - (artistKey(prev) === artistKey(t) ? 2.5 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    prev = pool.splice(best, 1)[0];
    out.push(prev);
  }
  return out;
}

const pick = <T,>(a: T[], n: number) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b.slice(0, n);
};

const AUDIUS_GENRES = ["Electronic", "Rock", "Metal", "Alternative", "Hip-Hop/Rap", "Experimental", "Punk", "Folk", "Pop", "Ambient", "Soundtrack", "World", "Jazz", "Acoustic", "Funk", "R&B/Soul", "Devotional", "Classical", "Reggae", "Podcasts", "Country", "Spoken Word", "Comedy", "Blues", "Kids", "Audiobooks", "Latin", "Lo-Fi", "Hyperpop", "Dancehall", "Techno", "Trap", "House", "Tech House", "Deep House", "Disco", "Electro", "Jungle", "Progressive House", "Hardstyle", "Glitch Hop", "Trance", "Future Bass", "Future House", "Tropical House", "Downtempo", "Drum & Bass", "Dubstep", "Jersey Club", "Vaporwave", "Moombahton"];

function audiusGenre(g: string | null) {
  const fam = genreFamily(g);
  return AUDIUS_GENRES.find((x) => x.toLowerCase() === fam) ?? AUDIUS_GENRES.find((x) => fam && x.toLowerCase().includes(fam));
}

/** Songs similar to `seed` that aren't in `exclude`. Mixes your library and Audius. */
export async function recommend(seed: Track, exclude: Set<string>, n = 4): Promise<Track[]> {
  const ok = (t: Track) => !exclude.has(t.id) && freshness(t) > -4;
  const candidates: Track[] = [];

  // From your own library: same genre / artist first.
  const local = useLibrary.getState().tracks.filter(ok);
  candidates.push(...local.filter((t) => similarity(seed, t) >= 1.5));

  // From Audius: the same artist's popular songs and what's trending in the same genre.
  const jobs: Promise<Track[]>[] = [];
  // YouTube Music / SoundCloud: the song's own radio
  if (seed.kind === "youtube" || seed.kind === "soundcloud") jobs.push(sources.radio(seed.id).then((t) => t.slice(0, 12)));
  if (seed.kind === "audius" && seed.artistId)
    jobs.push(audius.artistTracks({ id: seed.artistId, name: seed.artist } as Parameters<typeof audius.artistTracks>[0]).then((t) => t.slice(0, 10)));
  const g = audiusGenre(seed.genre);
  if (g) jobs.push(audius.trending("month", g));
  else if (seed.kind === "audius") jobs.push(audius.trending("week"));
  // songs you've played from the same sources count as candidates too
  const lib = useLibrary.getState();
  candidates.push(...lib.history.slice(0, 60).map((h) => lib.remote[h.id]).filter((t): t is Track => !!t && ok(t) && artistKey(t) === artistKey(seed)));
  const remote = (await Promise.all(jobs.map((j) => j.catch(() => [])))).flat().filter(ok);
  candidates.push(...remote);

  // Score, keep a varied top slice, then pick randomly from it.
  const seen = new Set<string>();
  const ranked = candidates
    .filter((t) => !seen.has(t.id) && seen.add(t.id))
    .map((t) => ({ t, s: similarity(seed, t) + Math.random() * 2 - (artistKey(t) === artistKey(seed) ? 1 : 0) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n * 4)
    .map((x) => x.t);

  // At most two songs per artist.
  const perArtist = new Map<string, number>();
  const varied = ranked.filter((t) => {
    const k = artistKey(t);
    perArtist.set(k, (perArtist.get(k) ?? 0) + 1);
    return perArtist.get(k)! <= 2;
  });
  return pick(varied, n).map((t) => ({ ...t, recommended: true }));
}
