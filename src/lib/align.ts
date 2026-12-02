import type { Line } from "./lyrics";
import { media } from "./media";

/**
 * Line synced lyrics up with a music video. Lyrics are timed to the song; a video is often longer
 * (a scene before the song, a break in the middle, an outro). Glint finds the plain song on
 * YouTube Music, compares how loud both are over time, and finds where each part of the song
 * sits in the video. Every line then moves by what its own part moved, so a pause in the middle
 * of the video doesn't throw off the lines before it.
 */

const RATE = 4000; // samples per second to decode at: plenty for loudness over time
const HOP = 0.05; // seconds per loudness step
const WINDOW = 20 / HOP; // compare 20 s stretches
const STEP = 8 / HOP; // every 8 s
const GOOD = 0.6; // how alike a stretch must be to trust it

async function loudness(id: string): Promise<Float32Array> {
  const res = await fetch(media(`glint-media://stream/${encodeURIComponent(id)}`));
  if (!res.ok) throw new Error(`stream ${res.status}`);
  const ctx = new OfflineAudioContext(1, RATE, RATE);
  const audio = await ctx.decodeAudioData(await res.arrayBuffer());
  const frame = Math.round(HOP * audio.sampleRate);
  const n = Math.floor(audio.length / frame);
  const out = new Float32Array(n);
  const chans = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const ch of chans) for (let j = i * frame, e = j + frame; j < e; j++) sum += ch[j] * ch[j];
    out[i] = Math.log10(1e-6 + sum / (frame * chans.length));
  }
  return out;
}

/** Where each stretch of the song is in the video: [song time, seconds later in the video]. */
function match(song: Float32Array, video: Float32Array, maxLag: number): [number, number][] {
  // running sums of the video for fast means / spreads of any stretch
  const s1 = new Float64Array(video.length + 1);
  const s2 = new Float64Array(video.length + 1);
  for (let i = 0; i < video.length; i++) (s1[i + 1] = s1[i] + video[i]), (s2[i + 1] = s2[i] + video[i] * video[i]);
  const minLag = -Math.round(2 / HOP);
  const found: [number, number, number][] = [];
  for (let a = 0; a + WINDOW <= song.length; a += STEP) {
    let m = 0;
    for (let i = a; i < a + WINDOW; i++) m += song[i];
    m /= WINDOW;
    let v = 0;
    const x = new Float32Array(WINDOW);
    for (let i = 0; i < WINDOW; i++) (x[i] = song[a + i] - m), (v += x[i] * x[i]);
    if (v < 1e-3) continue; // silence: nothing to match
    let best = -1;
    let bestLag = 0;
    for (let lag = Math.max(minLag, -a); lag <= maxLag && a + lag + WINDOW <= video.length; lag++) {
      const b = a + lag;
      const mean = (s1[b + WINDOW] - s1[b]) / WINDOW;
      const vv = s2[b + WINDOW] - s2[b] - WINDOW * mean * mean;
      if (vv < 1e-3) continue;
      let dot = 0;
      for (let i = 0; i < WINDOW; i++) dot += x[i] * video[b + i];
      const r = dot / Math.sqrt(v * vv);
      if (r > best) (best = r), (bestLag = lag);
    }
    if (best >= GOOD) found.push([(a + WINDOW / 2) * HOP, bestLag * HOP, best]);
  }
  // A video only adds to the song: later parts never move earlier. Keep the chain of stretches
  // that agrees with that and matches best overall (one stretch across a break can't drag the
  // rest along with a wrong lag).
  if (!found.length) return [];
  const best = found.map((f) => f[2]);
  const from = found.map(() => -1);
  for (let i = 0; i < found.length; i++)
    for (let j = 0; j < i; j++)
      if (found[i][1] >= found[j][1] - 0.3 && best[j] + found[i][2] > best[i]) (best[i] = best[j] + found[i][2]), (from[i] = j);
  let end = 0;
  for (let i = 1; i < found.length; i++) if (best[i] > best[end]) end = i;
  const kept: [number, number][] = [];
  for (let i = end; i >= 0; i = from[i]) kept.unshift([found[i][0], found[i][1]]);
  return kept;
}

/**
 * Where the video's extra parts begin: between two stretches that moved by different amounts,
 * the frame where the song stops matching the first and starts matching the second.
 * Returns [song time from which this lag holds, lag], in order.
 */
function breaks(points: [number, number][], song: Float32Array, video: Float32Array): [number, number][] {
  const out: [number, number][] = [[0, points[0][1]]];
  for (let k = 1; k < points.length; k++) {
    const [t1, l1] = points[k - 1];
    const [t2, l2] = points[k];
    if (Math.abs(l2 - l1) < 0.3) continue;
    const a = Math.round(t1 / HOP), b = Math.round(t2 / HOP);
    const L1 = Math.round(l1 / HOP), L2 = Math.round(l2 / HOP);
    const at = (i: number, L: number) => (i + L >= 0 && i + L < video.length ? video[i + L] - song[i] : NaN);
    // the two versions can differ in level: measure it where each lag is known to hold
    const level = (from: number, to: number, L: number) => {
      let s = 0, n = 0;
      for (let i = Math.max(0, from); i < Math.min(song.length, to); i++) {
        const d = at(i, L);
        if (!isNaN(d)) (s += d), n++;
      }
      return n ? s / n : 0;
    };
    const d1 = level(a - WINDOW / 2, a, L1);
    const d2 = level(b, b + WINDOW / 2, L2);
    const miss = (i: number, L: number, d: number) => {
      const x = at(i, L);
      return isNaN(x) ? 2 : Math.abs(x - d);
    };
    // cost of switching at s: first lag before it, second from it on
    let cost = 0;
    for (let i = a; i < b; i++) cost += miss(i, L2, d2);
    let best = cost, split = a;
    for (let s = a; s < b; s++) {
      cost += miss(s, L1, d1) - miss(s, L2, d2);
      if (cost < best) (best = cost), (split = s + 1);
    }
    out.push([split * HOP, l2]);
  }
  return out;
}

const cache = new Map<string, Promise<Line[] | null>>();

/**
 * The song's lines placed on the video, or null when the plain song can't be found or the two
 * don't sound alike enough. `lines` are timed to the song (`songLength` seconds long).
 */
export function alignToVideo(videoId: string, title: string, artist: string, songLength: number, lines: Line[]): Promise<Line[] | null> {
  let p = cache.get(videoId);
  if (!p) {
    p = run(videoId, title, artist, songLength, lines).catch((e) => {
      console.warn("[glint] lining lyrics up with the video", e);
      cache.delete(videoId);
      return null;
    });
    cache.set(videoId, p);
  }
  return p;
}

async function run(videoId: string, title: string, artist: string, songLength: number, lines: Line[]): Promise<Line[] | null> {
  const songId = await window.glint?.sources.songVersion(title, artist, songLength, videoId);
  if (!songId) return null;
  const [song, video] = await Promise.all([loudness(songId), loudness(videoId)]);
  const extra = (video.length - song.length) * HOP;
  const points = match(song, video, Math.round((Math.max(0, extra) + 4) / HOP));
  // need most of the song to agree, or this was a different recording
  if (points.length < 3 || points.length < (song.length / STEP) * 0.4) return null;
  const parts = breaks(points, song, video);
  const lagAt = (t: number) => {
    let lag = parts[0][1];
    for (const [from, l] of parts) if (t + 0.25 >= from) lag = l;
    return lag;
  };
  return lines.map((l) => ({ ...l, time: Math.max(0, l.time + lagAt(l.time)) }));
}
