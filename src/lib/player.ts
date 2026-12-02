import { create } from "zustand";
import type { Track } from "./types";
import { recommend, rememberPlayed, smartOrder } from "./smart";
import { useLibrary } from "./library";
import { isStreamed, sources } from "./sources";
import { createSpatial, type Spatial } from "./spatial";
import { createEffects, applySpeed, onTrackChange } from "./effects";
import { useSettings } from "./settings";
import { media } from "./media";

type Repeat = "off" | "all" | "one";
export type ShuffleMode = "off" | "on" | "smart";

interface PlayerState {
  queue: Track[];
  index: number;
  playing: boolean;
  buffering: boolean;
  time: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: ShuffleMode;
  repeat: Repeat;
  /** 3D audio: the song circles your head */
  spatial: boolean;
  error: string | null;
  /** a short message that stays a few seconds (e.g. why a song was skipped) */
  notice: string | null;
  nowPlayingOpen: boolean;
  current(): Track | null;
}

export const usePlayer = create<PlayerState>()((_set, get) => ({
  queue: [],
  index: -1,
  playing: false,
  buffering: false,
  time: 0,
  duration: 0,
  volume: Number(localStorage.getItem("glint-volume") ?? 0.8),
  muted: false,
  shuffle: (localStorage.getItem("glint-shuffle") as ShuffleMode) ?? "off",
  repeat: "off",
  spatial: localStorage.getItem("glint-3d") === "1",
  error: null,
  notice: null,
  nowPlayingOpen: false,
  current: () => get().queue[get().index] ?? null,
}));

const set = usePlayer.setState;
const get = usePlayer.getState;

// Two elements: local files are routed through Web Audio for the visualiser; radio streams play directly
// (cross-origin streams without CORS would be silenced by Web Audio).
const local = new Audio();
local.crossOrigin = "anonymous";
local.preload = "auto";
const stream = new Audio();
stream.preload = "none";
const els = [local, stream];
const el = () => (get().current()?.kind === "radio" ? stream : local);

let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let freq: Uint8Array<ArrayBuffer> | null = null;
let space: Spatial | null = null;
function ensureGraph() {
  if (ctx) return;
  try {
    ctx = new AudioContext();
    const src = ctx.createMediaElementSource(local);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.8;
    freq = new Uint8Array(analyser.frequencyBinCount);
    space = createSpatial(ctx);
    space.set(get().spatial);
    // equalizer, pitch and reverb before the 3D stage
    const fx = createEffects(ctx, local);
    src.connect(fx.input);
    fx.output.connect(space.input);
    void setOutputDevice(useSettings.getState().outputDevice);
    space.output.connect(analyser).connect(ctx.destination);
  } catch {
    ctx = null;
  }
}

/** 0..1 bass / overall energy for reactive visuals. Radio gets a gentle synthetic pulse. */
export function getLevels() {
  const s = get();
  if (!s.playing) return { bass: 0, energy: 0 };
  if (s.current()?.kind === "radio" || !analyser || !freq) {
    const t = performance.now() / 1000;
    const v = 0.35 + 0.15 * Math.sin(t * 2.1) * Math.sin(t * 0.7);
    return { bass: v, energy: v * 0.8 };
  }
  analyser.getByteFrequencyData(freq);
  let b = 0;
  for (let i = 0; i < 8; i++) b += freq[i];
  let e = 0;
  for (let i = 0; i < freq.length; i++) e += freq[i];
  return { bass: b / (8 * 255), energy: e / (freq.length * 255) };
}

export const getTime = () => el().currentTime;

/**
 * Where the song is as you hear it: sound leaves the speakers a little after the player's clock
 * (more with Bluetooth headphones). Lyrics follow this, so lines light up with the voice.
 */
export function getHeardTime() {
  const a = el();
  const lag = ctx && a === local ? (ctx.outputLatency || 0) + (ctx.baseLatency || 0) : 0;
  return Math.max(0, a.currentTime - Math.min(lag, 0.5) * a.playbackRate);
}

function applyVolume() {
  const { volume, muted } = get();
  for (const a of els) a.volume = muted ? 0 : volume * volume; // perceptual curve
}
applyVolume();

let hiddenSaved = 0;
// back on screen: catch the time up at once
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) set({ time: el().currentTime });
});

for (const a of els) {
  a.addEventListener("timeupdate", () => {
    if (a !== el()) return;
    // minimized: nothing on screen shows the time, so don't wake the page 4× a second for it
    if (document.hidden) {
      if (Math.floor(a.currentTime / 10) !== Math.floor(hiddenSaved / 10)) localStorage.setItem("glint-queue-time", String(Math.round((hiddenSaved = a.currentTime))));
      return;
    }
    set({ time: a.currentTime });
  });
  a.addEventListener("durationchange", () => a === el() && set({ duration: isFinite(a.duration) ? a.duration : 0 }));
  a.addEventListener("playing", () => a === el() && set({ playing: true, buffering: false, error: null }));
  a.addEventListener("pause", () => a === el() && set({ playing: false }));
  a.addEventListener("waiting", () => a === el() && set({ buffering: true }));
  a.addEventListener("error", () => {
    if (a !== el()) return;
    const t = get().current();
    set({ playing: false, buffering: false, error: `Couldn't play “${t?.title ?? "this song"}”.` });
    if (!t || !isStreamed(t)) return;
    // say why, then move on to the next song instead of stopping
    window.glint?.sources?.why(t.id).then((why) => {
      if (get().current()?.id !== t.id) return;
      const notice = `Skipped “${t.title}”: ${why ?? "it couldn't be streamed."}`;
      set({ error: null, notice });
      setTimeout(() => get().notice === notice && set({ notice: null }), 7000);
      setTimeout(() => get().current()?.id === t.id && next(true), 1200);
    });
  });
  a.addEventListener("ended", () => {
    if (a !== el()) return;
    if (get().repeat === "one") {
      a.currentTime = 0;
      a.play();
    } else next(true);
  });
}

function load(autoplay = true) {
  const t = get().current();
  for (const a of els) a.pause();
  if (!t) return;
  const a = el();
  const src = media(t.src);
  if (a.src !== src) a.src = src;
  else if (t.kind !== "radio") a.currentTime = 0;
  onTrackChange();
  applySpeed(a);
  set({ time: 0, duration: t.duration, error: null, buffering: autoplay });
  if (autoplay) play();
  updateMediaSession();
  if (!autoplay) return; // restored on start-up: not a play yet
  if (t.kind !== "radio") {
    rememberPlayed(t.id);
    useLibrary.getState().recordPlay(t);
  }
  smartFill();
  autoplayFill();
  prefetchNext();
}

// ---- autoplay: when what you picked runs out, keep going with songs of the same vibe
const core = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s*[([].*?[)\]]/g, "")
    .replace(/^.*?\s+[-–—]\s+/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
let autoplaying: string | null = null;

/** Seed = the song playing now (YouTube Music / SoundCloud radio). Runs when ≤ 2 songs are left. */
async function autoplayFill() {
  const { queue, index, shuffle } = get();
  const seed = queue[index];
  if (!seed || !isStreamed(seed) || shuffle === "smart" || !autoplayOn()) return;
  if (queue.length - index - 1 > 2 || autoplaying === seed.id) return;
  autoplaying = seed.id;
  try {
    const radio = await sources.radio(seed.id);
    const st = get();
    if (st.queue[st.index]?.id !== seed.id) return;
    const ids = new Set(st.queue.map((t) => t.id));
    // not another version of a song that's already queued ("Princess", "Princess (slowed)"…)
    const titles = new Set(st.queue.map((t) => core(t.title)));
    const perArtist = new Map<string, number>();
    const fresh = radio.filter((t) => {
      if (ids.has(t.id) || titles.has(core(t.title))) return false;
      titles.add(core(t.title));
      const a = t.artist.toLowerCase();
      perArtist.set(a, (perArtist.get(a) ?? 0) + 1);
      return perArtist.get(a)! <= 2;
    });
    if (fresh.length) set({ queue: [...st.queue, ...fresh.slice(0, 20).map((t) => ({ ...t, recommended: true }))] });
    prefetchNext();
  } catch {
    /* no radio for this song: the queue just ends */
  } finally {
    autoplaying = null;
  }
}

const autoplayOn = () => localStorage.getItem("glint-autoplay") !== "0";
export function setAutoplay(on: boolean) {
  localStorage.setItem("glint-autoplay", on ? "1" : "0");
}
export const getAutoplay = autoplayOn;

/** Play one song you picked (search, lyrics), then songs that sound like it. */
export function playSong(t: Track) {
  playTracks([t], 0, { shuffle: false });
}

/** Resolve the next streamed song's audio in the background so skipping is instant. */
function prefetchNext() {
  const { queue, index } = get();
  // the next two songs go into the disk cache, so skipping starts at once
  for (const n of queue.slice(index + 1, index + 3)) if (isStreamed(n)) sources.prefetch(n.id);
}

export function play() {
  const t = get().current();
  if (!t) return;
  if (t.kind !== "radio") {
    ensureGraph();
    ctx?.resume();
  }
  el().play().catch(() => set({ playing: false, buffering: false }));
}

export function pause() {
  el().pause();
}

export function toggle() {
  if (get().playing) pause();
  else if (!get().current()) playSomething();
  else play();
}

/** Nothing loaded (fresh start, taskbar Play): play what you listened to last, else your liked songs. */
export function playSomething() {
  const lib = useLibrary.getState();
  const index = new Map([...Object.values(lib.remote), ...lib.tracks].map((t) => [t.id, t]));
  const pick = (ids: string[]) => ids.map((id) => index.get(id)).filter((t): t is Track => !!t);
  const recent = pick(lib.history.map((h) => h.id)).slice(0, 50);
  const list = recent.length ? recent : pick(lib.liked).length ? pick(lib.liked) : lib.tracks;
  if (list.length) playTracks(list, 0, { shuffle: !recent.length });
}

/**
 * Start playing a list. opts.shuffle: true = "Shuffle" button (keeps smart mode if it's on),
 * false = "Play" in order (turns shuffle off), undefined = keep the current mode.
 */
export function playTracks(tracks: Track[], start = 0, opts: { shuffle?: boolean } = {}) {
  if (!tracks.length) return;
  const cur = get().shuffle;
  const mode: ShuffleMode = opts.shuffle === false ? "off" : opts.shuffle ? (cur === "smart" ? "smart" : "on") : cur;
  const first = opts.shuffle ? tracks[Math.floor(Math.random() * tracks.length)] : tracks[start];
  let queue = [...tracks];
  let index = start;
  if (mode === "smart") {
    queue = smartOrder(first, tracks);
    index = 0;
  } else if (mode === "on") {
    queue = [first, ...shuffled(tracks.filter((t) => t !== first))];
    index = 0;
  }
  setShuffle(mode);
  set({ queue, index });
  load();
}

function setShuffle(shuffle: ShuffleMode) {
  set({ shuffle });
  localStorage.setItem("glint-shuffle", shuffle);
}

let filling: Promise<void> | null = null;
/** Smart shuffle: keep a recommended song every few tracks and never let the queue run dry. */
function smartFill(): Promise<void> {
  filling ??= doSmartFill().finally(() => (filling = null));
  return filling;
}

async function doSmartFill() {
  const { shuffle, queue, index } = get();
  const seed = queue[index];
  if (shuffle !== "smart" || !seed || seed.kind === "radio") return;
  const upcoming = queue.slice(index + 1);
  const need = upcoming.length < 3 ? 4 : upcoming.slice(0, 4).some((t) => t.recommended) ? 0 : 1;
  if (!need) return;
  {
    const recs = await recommend(seed, new Set(queue.map((t) => t.id)), need);
    const st = get();
    if (st.shuffle !== "smart" || st.queue[st.index]?.id !== seed.id || !recs.length) return;
    const q = [...st.queue];
    if (need > 1) q.push(...recs);
    else q.splice(st.index + 3, 0, recs[0]); // after the next two of your songs
    set({ queue: q });
  }
}

const shuffled = <T,>(a: T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

export function playAt(index: number) {
  set({ index });
  load();
}

export function next(auto = false) {
  const { index, queue, repeat } = get();
  if (!queue.length) return playSomething();
  if (index + 1 < queue.length) set({ index: index + 1 });
  else if (get().shuffle === "smart" && queue[index]?.kind !== "radio") {
    smartFill().then(() => get().index + 1 < get().queue.length && (set({ index: get().index + 1 }), load()));
    return;
  }
  else if (repeat === "all" || !auto) set({ index: 0 });
  else {
    set({ playing: false });
    return;
  }
  load();
}

export function prev() {
  if (!get().queue.length) return playSomething();
  if (el().currentTime > 3 && get().current()?.kind !== "radio") {
    seek(0);
    return;
  }
  const { index, queue } = get();
  set({ index: index > 0 ? index - 1 : queue.length - 1 });
  load();
}

export function seek(t: number) {
  const a = el();
  if (!isFinite(a.duration)) return;
  a.currentTime = Math.max(0, Math.min(t, a.duration));
  set({ time: a.currentTime });
}

export function setVolume(v: number) {
  set({ volume: Math.max(0, Math.min(1, v)), muted: false });
  localStorage.setItem("glint-volume", String(get().volume));
  applyVolume();
}

export function toggleMute() {
  set({ muted: !get().muted });
  applyVolume();
}

/** Cycles Off → Shuffle → Smart shuffle → Off, re-ordering what's left after the current song. */
export function toggleShuffle() {
  const { shuffle, queue, index } = get();
  const next: ShuffleMode = shuffle === "off" ? "on" : shuffle === "on" ? "smart" : "off";
  setShuffle(next);
  const cur = queue[index];
  if (!cur) return;
  const mine = queue.filter((t, i) => i !== index && !t.recommended);
  if (next === "on") set({ queue: [cur, ...shuffled(mine)], index: 0 });
  else if (next === "smart") {
    set({ queue: smartOrder(cur, mine), index: 0 });
    smartFill();
  } else set({ queue: [...queue.slice(0, index + 1), ...queue.slice(index + 1).filter((t) => !t.recommended)] });
}

export function cycleRepeat() {
  const order: Repeat[] = ["off", "all", "one"];
  set({ repeat: order[(order.indexOf(get().repeat) + 1) % 3] });
}

export function playNext(t: Track) {
  const { queue, index } = get();
  if (index < 0) return playTracks([t]);
  const q = [...queue];
  q.splice(index + 1, 0, t);
  set({ queue: q });
}

export function addToQueue(t: Track) {
  if (get().index < 0) return playTracks([t]);
  set({ queue: [...get().queue, t] });
}

export function removeFromQueue(i: number) {
  const { queue, index } = get();
  if (i === index) return;
  set({ queue: queue.filter((_, j) => j !== i), index: i < index ? index - 1 : index });
}

// ---- keep the queue across restarts, so Play (and the taskbar buttons) pick up where you left off
const SAVE_KEY = "glint-queue";
/** the position alone, saved often (tiny); the queue only when it changes */
const TIME_KEY = "glint-queue-time";
let saveTimer = 0;
usePlayer.subscribe((s, prev) => {
  if (s.queue === prev.queue && s.index === prev.index) {
    if (Math.floor(s.time / 10) !== Math.floor(prev.time / 10)) localStorage.setItem(TIME_KEY, String(Math.round(s.time)));
    return;
  }
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const queue = s.queue.filter((t) => !t.ephemeral && t.kind !== "radio" && !t.src.startsWith("blob:"));
    const cur = s.queue[s.index];
    const index = cur ? queue.indexOf(cur) : -1;
    localStorage.setItem(SAVE_KEY, JSON.stringify({ queue: queue.slice(Math.max(0, index - 50), index + 150), index: Math.min(index, 50), time: 0 }));
    localStorage.setItem(TIME_KEY, String(Math.round(s.time)));
  }, 500);
});

function restoreQueue() {
  // Settings → Playback → "Start empty"
  if (useSettings.getState().startEmpty) return;
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as { queue: Track[]; index: number; time: number } | null;
    if (!saved?.queue?.length || saved.index < 0 || !saved.queue[saved.index]) return;
    set({ queue: saved.queue, index: saved.index });
    load(false);
    const a = el();
    a.preload = "metadata";
    const at = Number(localStorage.getItem(TIME_KEY)) || saved.time;
    a.addEventListener("loadedmetadata", () => at > 0 && at < a.duration - 2 && ((a.currentTime = at), set({ time: at })), { once: true });
    set({ time: at });
  } catch {
    /* bad save: start empty */
  }
}
restoreQueue();

/** 3D audio on / off (headphones recommended). Radio streams play without it. */
export function toggleSpatial() {
  const on = !get().spatial;
  set({ spatial: on });
  localStorage.setItem("glint-3d", on ? "1" : "0");
  if (on) {
    ensureGraph();
    ctx?.resume();
  }
  space?.set(on);
}

/** Settings → Playback → Audio output device ("" = system default). */
export async function setOutputDevice(id: string) {
  type Sink = { setSinkId?(id: string): Promise<void> };
  for (const target of [ctx as unknown as Sink | null, local as unknown as Sink, stream as unknown as Sink]) {
    try {
      await target?.setSinkId?.(id);
    } catch {
      /* device gone: stays on the old one */
    }
  }
}

// Settings → Playback → "Pause on device change": headphones unplugged (or a new device) pauses
let outputs = "";
navigator.mediaDevices?.enumerateDevices().then((d) => (outputs = d.filter((x) => x.kind === "audiooutput").map((x) => x.deviceId).join()));
navigator.mediaDevices?.addEventListener?.("devicechange", async () => {
  const now = (await navigator.mediaDevices.enumerateDevices()).filter((x) => x.kind === "audiooutput").map((x) => x.deviceId).join();
  if (now !== outputs && useSettings.getState().pauseOnDeviceChange && get().playing) pause();
  outputs = now;
});

export const setNowPlayingOpen = (nowPlayingOpen: boolean) => set({ nowPlayingOpen });

/** Radio: update the displayed title to the current song without touching the stream. */
export function patchCurrent(patch: Partial<Track>) {
  const { queue, index } = get();
  if (!queue[index]) return;
  const q = [...queue];
  q[index] = { ...q[index], ...patch };
  set({ queue: q });
  updateMediaSession();
}

function updateMediaSession() {
  const t = get().current();
  if (!("mediaSession" in navigator) || !t) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album,
    artwork: t.cover && !t.cover.startsWith("glint-media") ? [{ src: t.cover, sizes: "512x512" }] : [],
  });
}
if ("mediaSession" in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", play);
  ms.setActionHandler("pause", pause);
  ms.setActionHandler("nexttrack", () => next());
  ms.setActionHandler("previoustrack", prev);
  ms.setActionHandler("seekto", (d) => d.seekTime != null && seek(d.seekTime));
}
