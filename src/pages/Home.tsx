import { AnimatePresence, motion } from "framer-motion";
import { ExternalLink, LayoutGrid, Loader2, Pause, Play, Shuffle } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { HomeMore } from "../components/HomeMore";
import { useFrozenWhileHidden } from "../lib/visible";
import clsx from "clsx";
import { Cover } from "../components/Cover";
import { EqBars } from "../components/TrackList";
import { groupAlbums, useLibrary, useTrackIndex } from "../lib/library";
import { playTracks, toggle, usePlayer } from "../lib/player";
import { stationTrack, useStations } from "../lib/radio";
import { useSettings } from "../lib/settings";
import { useCoverColor } from "../lib/color";
import { openRef, tracksOf, type Ref } from "../lib/collections";
import { hiRes } from "../lib/sources";
import type { Track } from "../lib/types";

interface Feature {
  id: string;
  chip: string;
  title: string;
  sub: string;
  cover: string | null;
  seed: string;
  live?: boolean;
  /** the songs, fetched on first play when not known yet */
  tracks: () => Promise<Track[]>;
  /** is the playing song part of this? */
  has(t: Track | null): boolean;
  open?(): void;
}

const typeName = (r: Ref) => (r.type === "artist" ? "Artist" : r.type === "album" ? "Album" : "Playlist");

export function Home() {
  // minimized: keep showing what was there, don't follow every song change
  const history = useFrozenWhileHidden(useLibrary((s) => s.history));
  const recent = useFrozenWhileHidden(useLibrary((s) => s.recent));
  const tracks = useLibrary((s) => s.tracks);
  const byId = useTrackIndex();
  const { stations } = useStations();
  const go = useSettings((s) => s.go);
  const cur = usePlayer((s) => s.current());
  const playing = usePlayer((s) => s.playing);

  // What you played last, then the albums / playlists / artists you came back to, then your own
  // albums, then trending on Audius and live radio, so the row is always full.
  const items: Feature[] = useMemo(() => {
    const out: Feature[] = [];
    const played = history.map((h) => byId.get(h.id)).filter((t): t is Track => !!t);
    const last = played[0];
    if (last)
      out.push({
        id: `last:${last.id}`, chip: "Song", title: last.title, sub: [last.artist, last.album].filter(Boolean).join(" · "),
        cover: last.cover, seed: last.album || last.title, tracks: async () => played.slice(0, 50), has: (t) => t?.id === last.id,
        open: last.albumId ? () => go({ page: "item", id: last.albumId! }) : undefined,
      });
    // the album of the song you played last is already the first card
    for (const r of recent.filter((r) => r.id !== last?.albumId).slice(0, 4)) {
      let cached: Track[] | null = null;
      out.push({
        id: `ref:${r.id}`, chip: r.source === "glint" ? "Your playlist" : typeName(r), title: r.title, sub: r.sub,
        cover: r.cover, seed: r.title, tracks: async () => (cached ??= await tracksOf(r)), has: (t) => !!t && !!cached?.some((x) => x.id === t.id), open: () => openRef(r),
      });
    }
    for (const a of groupAlbums(tracks).slice(0, Math.max(0, 5 - out.length))) {
      if (out.some((o) => o.id === `ref:${a.id}`)) continue;
      out.push({
        id: `local:${a.id}`, chip: "Album", title: a.title, sub: `${a.artist} · ${a.tracks.length} songs`,
        cover: a.cover, seed: a.title, tracks: async () => a.tracks, has: (t) => a.tracks.some((x) => x.id === t?.id), open: () => go({ page: "album", id: a.id }),
      });
    }
    for (const s of (stations ?? []).slice(0, Math.max(0, 5 - out.length))) {
      const t = stationTrack(s);
      out.push({ id: s.id, chip: "Live radio", title: s.title, sub: s.description, cover: s.image, seed: s.title, live: true, tracks: async () => [t], has: (x) => x?.id === t.id });
    }
    return out.slice(0, 5);
  }, [history, recent, tracks, byId, stations, go]);

  const [selId, setSelId] = useState<string | null>(null);
  const sel = items.find((i) => i.id === selId) ?? items[0];
  const color = useCoverColor(sel?.cover, sel?.seed);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const isCur = !!sel?.has(cur);

  const start = async (f: Feature, shuffle = false) => {
    if (f.has(usePlayer.getState().current())) return toggle();
    setLoadingId(f.id);
    const ts = await f.tracks().catch(() => []);
    setLoadingId(null);
    if (f.id.startsWith("ref:")) useLibrary.getState().touch(recent.find((r) => `ref:${r.id}` === f.id)!);
    playTracks(ts, 0, { shuffle });
  };

  const scroller = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  // while the wheel moves the page, cards under the pointer don't react (no hover restyles, no
  // look-ups for the song you pass over): that kept interrupting smooth scrolling
  const settle = useRef(0);
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const past = el.scrollTop > 40;
    if (past !== scrolled) setScrolled(past);
    // only the content goes still: the scroller itself must keep taking the wheel
    el.classList.add("scrolling");
    clearTimeout(settle.current);
    settle.current = window.setTimeout(() => el.classList.remove("scrolling"), 150);
  };

  return (
    <div className="absolute inset-0 overflow-hidden">
      {/* the page scrolls: the hero fills the window, more rows to explore below it */}
      <div ref={scroller} onScroll={onScroll} className="relative h-full overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]">
      <div className="relative isolate flex h-full min-h-[600px] flex-col px-12 pb-6 pt-20">
        {/* backdrop: the selected artwork, large and soft. It is part of the hero and scrolls away
            with it, drawn once on its own layer (a fixed blur behind scrolling rows made scrolling lag). */}
        <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden [transform:translateZ(0)]">
          <AnimatePresence mode="sync">
            {sel && (
              <motion.div key={sel.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.7 }} className="absolute inset-0">
                {/* a small picture blurred a little and stretched: looks the same as a big blur, far cheaper */}
                <div className="absolute left-0 top-0 h-[10%] w-[10%] origin-top-left scale-[11] opacity-40 blur-[6px] saturate-150">
                  <Cover src={sel.cover} seed={sel.seed} className="size-full" rounded="" mark={false} />
                </div>
                <div className="absolute -right-[10%] top-[5%] size-[70vh] rounded-full opacity-40" style={{ background: `radial-gradient(closest-side, ${color}, transparent)` }} />
              </motion.div>
            )}
          </AnimatePresence>
          <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/70 to-bg/10" />
          <div className="absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-bg via-bg/80 to-transparent" />
        </div>

        {sel ? (
          <div className="flex min-h-0 flex-1 items-center justify-between gap-12">
            <motion.div key={sel.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="min-w-0 max-w-xl">
              {sel.live && (
                <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/[0.08] px-3 py-1 text-xs font-medium text-white/80 ring-1 ring-inset ring-white/10">
                  <span className="size-1.5 rounded-full bg-red-400" /> Live radio
                </p>
              )}
              <h1 className="title-clamp line-clamp-2 text-[60px] font-bold tracking-[-0.035em]">{sel.title}</h1>
              <p className="mt-4 line-clamp-2 max-w-md text-sm leading-relaxed text-white/60">{sel.sub}</p>
              <div className="mt-7 flex items-center gap-2">
                <button
                  onClick={() => start(sel)}
                  className="focus-ring inline-flex h-11 min-w-36 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-semibold text-black transition hover:bg-white/90 active:scale-[0.98]"
                >
                  {loadingId === sel.id ? <Loader2 className="size-4 animate-spin" /> : isCur && playing ? <Pause className="size-4 fill-black" /> : <Play className="size-4 fill-black" />}
                  {isCur && playing ? "Pause" : sel.live ? "Listen live" : isCur ? "Resume" : "Play"}
                </button>
                {!sel.live && (
                  <GlassBtn label="Shuffle" onClick={() => start(sel, true)}>
                    <Shuffle className="size-[18px]" />
                  </GlassBtn>
                )}
                {sel.open && (
                  <GlassBtn label="Open" onClick={sel.open}>
                    <ExternalLink className="size-[18px]" />
                  </GlassBtn>
                )}
              </div>
            </motion.div>
            <motion.div key={`${sel.id}-art`} initial={{ opacity: 0, scale: 0.96, rotate: -2 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }} className="hidden shrink-0 lg:block">
              <Cover src={hiRes(sel.cover)} seed={sel.seed} className="size-[min(40vh,380px)] shadow-2xl shadow-black/60 ring-1 ring-white/10" rounded="rounded-3xl" />
            </motion.div>
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* the row: artwork with just the name, like a launcher's tiles */}
        <div className="flex gap-4">
          {items.map((i) => {
            const on = i.id === sel?.id;
            return (
              <button
                key={i.id}
                onClick={() => setSelId(i.id)}
                onDoubleClick={() => start(i)}
                className={clsx(
                  "focus-ring group relative h-[150px] min-w-0 flex-1 overflow-hidden rounded-2xl text-left transition duration-300",
                  on ? "shadow-2xl shadow-black/60 ring-2 ring-white" : "ring-1 ring-white/[0.08] hover:ring-white/25",
                )}
              >
                <Cover
                  src={i.cover}
                  seed={i.seed}
                  className={clsx("absolute inset-0 size-full transition duration-500 group-hover:scale-105", on ? "brightness-100" : "brightness-[0.7] group-hover:brightness-90")}
                  rounded=""
                  mark={false}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
                {i.has(cur) && playing && (
                  <span className="absolute right-3 top-3 grid size-7 place-items-center rounded-full bg-black/60">
                    <EqBars />
                  </span>
                )}
                <p className="absolute inset-x-4 bottom-3.5 truncate text-[22px] font-bold tracking-[-0.02em] drop-shadow-lg">{i.title}</p>
              </button>
            );
          })}
          {items.length === 0 && Array.from({ length: 5 }, (_, k) => <div key={k} className="h-[150px] flex-1 animate-pulse rounded-2xl bg-white/[0.04]" />)}
          <button
            onClick={() => go({ page: "library" })}
            className="focus-ring grid h-[150px] w-24 shrink-0 place-items-center rounded-2xl bg-white/[0.06] text-white/80 ring-1 ring-inset ring-white/[0.08] transition hover:bg-white/[0.12] hover:text-white"
            aria-label="Everything in your library"
            title="Library"
          >
            <LayoutGrid className="size-7" />
          </button>
        </div>
      </div>
      <div className="relative bg-bg">
        <HomeMore />
      </div>
      </div>
      {/* the title bar floats over the page: keep it readable once you scroll */}
      <div className={clsx("pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-bg to-transparent transition-opacity", scrolled ? "opacity-100" : "opacity-0")} />
    </div>
  );
}

function GlassBtn({ label, onClick, children }: { label: string; onClick(): void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="focus-ring grid size-11 place-items-center rounded-xl bg-white/[0.08] text-white/80 ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.14] hover:text-white">
      {children}
    </button>
  );
}
