import { ArtistLinks } from "./ArtistLinks";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Copy, Flag, ImageDown, Loader2, Music2, Pause, Play, SkipBack, SkipForward, Speech, Timer } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { Cover } from "./Cover";
import { Slider } from "./Slider";
import { getHeardTime, getLevels, next, prev, seek, setNowPlayingOpen, toggle, usePlayer } from "../lib/player";
import { useVisible } from "../lib/visible";
import { go } from "../lib/settings";
import { lyricsOffset, reportLyrics, setLyricsOffset, useLyrics, type Line, type ReportReason } from "../lib/lyrics";
import { useCoverColor } from "../lib/color";
import { fmtTime } from "../lib/types";
import { exportCard } from "../lib/cards";
import { hiRes } from "../lib/sources";

export function NowPlaying() {
  const open = usePlayer((s) => s.nowPlayingOpen);
  const t = usePlayer((s) => s.current());
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && setNowPlayingOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  // minimized: let it go; it comes back as it was (lyrics are cached) when the window does
  const visible = useVisible();
  return <AnimatePresence>{open && t && visible && <Inner key="np" />}</AnimatePresence>;
}

function Inner() {
  const t = usePlayer((s) => s.current())!;
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const time = usePlayer((s) => s.time);
  const duration = usePlayer((s) => s.duration);
  const color = useCoverColor(t.cover, t.album);
  const { lyrics, loading } = useLyrics(t);
  const glow = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);

  // Audio-reactive glow + cover breathing.
  useEffect(() => {
    let raf = 0;
    let smooth = 0;
    let drawn = -1;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const { bass } = getLevels();
      smooth += (bass - smooth) * 0.25;
      // paused or quiet: nothing moves, so don't touch the page (no repaint of the big blur)
      if (Math.abs(smooth - drawn) < 0.004) return;
      drawn = smooth;
      if (glow.current) {
        glow.current.style.opacity = String(0.45 + smooth * 0.55);
        glow.current.style.transform = `scale(${1 + smooth * 0.25})`;
      }
      if (art.current) art.current.style.transform = `scale(${1 + smooth * 0.025})`;
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }} transition={{ duration: 0.35, ease: [0.2, 0.7, 0.2, 1] }} className="fixed inset-0 z-50 overflow-hidden bg-bg">
      <div className="absolute inset-0 scale-125 opacity-60 blur-[90px]">
        <Cover src={t.cover} seed={t.album} className="size-full" rounded="" mark={false} />
      </div>
      <div ref={glow} className="absolute left-[8%] top-1/2 size-[46vw] -translate-y-1/2 rounded-full blur-[120px] transition-[background] will-change-transform" style={{ background: color }} />
      <div className="absolute inset-0 bg-gradient-to-r from-black/40 via-black/50 to-black/80" />

      <div className="drag relative flex h-16 items-center px-5">
        <button onClick={() => setNowPlayingOpen(false)} className="no-drag focus-ring grid size-10 place-items-center rounded-xl text-white/80 transition hover:bg-white/10 hover:text-white" aria-label="Close now playing">
          <ChevronDown className="size-5" />
        </button>
      </div>

      <div className="relative grid h-[calc(100%-4rem)] grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-12 px-16 pb-12">
        <div className="flex flex-col justify-center">
          <div ref={art} className="w-full max-w-[440px] transition-transform duration-75">
            <Cover src={t.cover} seed={t.album} className="aspect-square w-full shadow-2xl shadow-black/60" rounded="rounded-3xl" />
          </div>
          <div className="mt-8 max-w-[440px]">
            <h2 className="truncate text-3xl font-bold tracking-tight">{t.title}</h2>
            <p className="mt-1 truncate text-white/60">
              <ArtistLinks t={t} />
              {t.album && t.album !== t.title ? (
                t.albumId && (t.kind === "youtube" || t.kind === "soundcloud") ? (
                  <>
                    {" · "}
                    <span role="link" onClick={() => (setNowPlayingOpen(false), go({ page: "item", id: t.albumId! }))} className="cursor-pointer hover:text-white hover:underline">{t.album}</span>
                  </>
                ) : (
                  ` · ${t.album}`
                )
              ) : null}
            </p>
            <div className="mt-6 flex items-center gap-3 text-[11px] tabular-nums text-white/60">
              <span className="w-9 text-right">{fmtTime(time)}</span>
              <Slider value={time} max={duration || 1} onCommit={seek} className="flex-1" />
              <span className="w-9">{fmtTime(duration)}</span>
            </div>
            <div className="mt-4 flex items-center justify-center gap-4">
              <button onClick={prev} className="grid size-11 place-items-center rounded-full text-white/80 hover:bg-white/10 hover:text-white" aria-label="Previous"><SkipBack className="size-5 fill-current" /></button>
              <button onClick={toggle} className="grid size-14 place-items-center rounded-full bg-white text-black transition hover:scale-105" aria-label={playing ? "Pause" : "Play"}>
                {buffering ? <Loader2 className="size-5 animate-spin" /> : playing ? <Pause className="size-5 fill-black" /> : <Play className="ml-0.5 size-5 fill-black" />}
              </button>
              <button onClick={() => next()} className="grid size-11 place-items-center rounded-full text-white/80 hover:bg-white/10 hover:text-white" aria-label="Next"><SkipForward className="size-5 fill-current" /></button>
            </div>
          </div>
        </div>

        <div className="relative min-h-0">
          {!loading && lyrics && <LyricsTools t={t} source={lyrics.source} />}
          {loading ? (
            <Center><Loader2 className="size-6 animate-spin text-white/50" /></Center>
          ) : lyrics?.synced ? (
            <>
              <SyncedLyrics lines={lyrics.lines} trackId={t.id} shift={lyrics.shift} song={{ title: t.title, artist: t.artist, cover: t.cover, color }} />
              {lyrics.estimated && <p className="pointer-events-none absolute left-0 top-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/25">Timing estimated</p>}
            </>
          ) : lyrics ? (
            <div className="h-full overflow-y-auto py-[20vh] text-2xl font-semibold leading-relaxed text-white/80">
              {lyrics.text.split("\n").map((line, i) =>
                /^\[.*\]$/.test(line.trim()) ? (
                  <p key={i} className="mt-6 text-xs font-bold uppercase tracking-[0.14em] text-white/35">{line.trim().slice(1, -1)}</p>
                ) : (
                  <p key={i} className={line.trim() ? "" : "h-4"}>{line}</p>
                ),
              )}
            </div>
          ) : (
            <Center>
              <p className="text-2xl font-semibold text-white/80">No lyrics for this one</p>
              <p className="mt-2 text-sm text-white/50">Drop a matching .lrc file next to the song to add your own.</p>
            </Center>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center text-center">{children}</div>;
}

type Shown = Line & { kind: "sung" | "music" | "spoken" };

/** Instrumental parts (empty lines, a long intro) and spoken / ad-lib lines ("(Hey)") get icons. */
function prepare(lines: Line[], intro = false): Shown[] {
  const out: Shown[] = [];
  const firstSung = lines.find((l) => l.text.trim());
  // before the first line: an intro (named when it's a video's extra start)
  if (firstSung && firstSung.time > 4) out.push({ time: 0, text: intro ? "Intro" : "", kind: "music" });
  for (const l of lines) {
    const text = l.text.trim();
    const spoken = /^\(.*\)$/.test(text) || /^\[?(spoken|speaking|talking|intro speech)\b/i.test(text);
    out.push({ ...l, text, kind: !text ? "music" : spoken ? "spoken" : "sung" });
  }
  // two instrumental markers in a row are one
  return out.filter((l, i) => !(l.kind === "music" && out[i - 1]?.kind === "music"));
}

function SyncedLyrics({ lines, trackId, shift, song }: { lines: Line[]; trackId: string; shift?: number; song: { title: string; artist: string; cover: string | null; color: string } }) {
  // lyric card: pick lines, then save or copy the picture
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [active, setActive] = useState(-1);
  const [offset, setOffset] = useState(() => lyricsOffset(trackId));
  const [tapSync, setTapSync] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const userScroll = useRef(0);
  const shown = useMemo(() => prepare(lines, !!shift), [lines, shift]);
  const times = useMemo(() => shown.map((l) => l.time + offset), [shown, offset]);

  useEffect(() => {
    setOffset(lyricsOffset(trackId));
    const on = (e: Event) => (e as CustomEvent<string>).detail === trackId && setOffset(lyricsOffset(trackId));
    const sync = () => setTapSync(true);
    window.addEventListener("glint-lyrics-offset", on);
    window.addEventListener("glint-lyrics-tapsync", sync);
    const pick = () => (setPicking(true), setPicked([]));
    window.addEventListener("glint-lyrics-pick", pick);
    return () => {
      window.removeEventListener("glint-lyrics-offset", on);
      window.removeEventListener("glint-lyrics-tapsync", sync);
      window.removeEventListener("glint-lyrics-pick", pick);
    };
  }, [trackId]);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const now = getHeardTime() + 0.15;
      let i = -1;
      for (let j = 0; j < times.length && times[j] <= now; j++) i = j;
      setActive((a) => (a === i ? a : i));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [times]);

  useEffect(() => {
    if (Date.now() - userScroll.current < 3000) return;
    const el = refs.current[Math.max(0, active)];
    const b = box.current;
    if (el && b) b.scrollTo({ top: el.offsetTop - b.clientHeight * 0.38, behavior: "smooth" });
  }, [active]);

  return (
    <>
      {picking && (
        <div className="absolute inset-x-0 bottom-4 z-10 flex justify-center">
          <div className="flex items-center gap-2 rounded-2xl bg-[#1c1c1f]/95 p-2 pl-4 shadow-2xl ring-1 ring-white/10 backdrop-blur-xl">
            <span className="mr-2 text-sm text-white/70">{picked.length ? `${picked.length} line${picked.length === 1 ? "" : "s"} picked` : "Click the lines for your card"}</span>
            {(["save", "copy"] as const).map((mode) => (
              <button
                key={mode}
                disabled={!picked.length}
                onClick={() => {
                  void exportCard({ kind: "lyrics", lines: picked.map((i) => shown[i].text.replace(/^\((.*)\)$/, "$1")), title: song.title, artist: song.artist, cover: song.cover ? (hiRes(song.cover) ?? song.cover) : null, color: song.color }, `${song.title} lyrics`, mode);
                  setPicking(false);
                }}
                className={clsx("inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-semibold transition disabled:opacity-40", mode === "save" ? "bg-white text-black hover:bg-white/90" : "bg-white/10 hover:bg-white/15")}
              >
                {mode === "save" ? <ImageDown className="size-4" /> : <Copy className="size-4" />}
                {mode === "save" ? "Save" : "Copy"}
              </button>
            ))}
            <button onClick={() => setPicking(false)} className="h-9 rounded-xl px-3 text-sm font-semibold text-white/60 hover:text-white">
              Cancel
            </button>
          </div>
        </div>
      )}
      {tapSync && (
        <div className="absolute inset-x-0 top-3 z-10 flex justify-center">
          <p className="flex items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black shadow-xl">
            Click the line that's being sung right now
            <button onClick={() => setTapSync(false)} className="text-black/50 hover:text-black">Cancel</button>
          </p>
        </div>
      )}
      <div ref={box} onWheel={() => (userScroll.current = Date.now())} className="h-full overflow-y-auto py-[40vh] [mask-image:linear-gradient(transparent,black_18%,black_70%,transparent)] [&::-webkit-scrollbar]:hidden">
        {shown.map((l, i) => (
          <button
            key={i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            onClick={() => {
              if (picking) {
                if (l.kind === "music") return;
                setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length >= 8 ? p : [...p, i].sort((a, b) => a - b)));
                return;
              }
              if (tapSync && l.kind !== "music") {
                // this line is being sung now: shift every line by the difference
                setLyricsOffset(trackId, getHeardTime() - l.time);
                setTapSync(false);
              } else seek(Math.max(0, l.time + offset));
            }}
            className={clsx(
              "block w-full origin-left py-2.5 text-left leading-tight tracking-tight transition-all duration-500",
              l.kind === "spoken" ? "text-[26px] font-semibold italic" : "text-[34px] font-bold",
              i === active ? "scale-100 text-white" : "scale-[0.97] text-white/30 hover:text-white/60",
              tapSync && l.kind !== "music" && "hover:!text-white",
              picking && (picked.includes(i) ? "!scale-100 !text-white !blur-none rounded-xl bg-white/10 px-3" : "!blur-none hover:!text-white/70"),
              Math.abs(i - active) > 3 && i !== active && "blur-[1.5px]",
            )}
          >
            {l.kind === "music" ? (
              <span className="inline-flex items-center gap-4">
                <Music2 className={clsx("size-8 shrink-0", i === active && "animate-pulse")} strokeWidth={2.25} />
                {l.text && <span className="text-2xl font-semibold">{l.text}</span>}
              </span>
            ) : l.kind === "spoken" ? (
              <span className="inline-flex items-center gap-3">
                <Speech className="size-6 shrink-0 not-italic opacity-80" />
                {l.text.replace(/^\((.*)\)$/, "$1")}
              </span>
            ) : (
              l.text
            )}
          </button>
        ))}
      </div>
    </>
  );
}

/** Timing nudge and report flag above the lyrics. */
function LyricsTools({ t, source }: { t: { id: string; title: string; artist: string }; source?: string }) {
  const [open, setOpen] = useState<null | "timing" | "report">(null);
  const [offset, setOffset] = useState(() => lyricsOffset(t.id));
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => {
    setOffset(lyricsOffset(t.id));
    setOpen(null);
  }, [t.id]);
  const nudge = (d: number) => {
    const v = Math.round((offset + d) * 10) / 10;
    setOffset(v);
    setLyricsOffset(t.id, v);
  };
  const send = () => {
    if (!reason) return;
    reportLyrics(t.id, source, reason, detail);
    setSent(true);
    setTimeout(() => {
      setSent(false);
      setReason(null);
      setDetail("");
      setOpen(reason === "out-of-sync" ? "timing" : null);
    }, 900);
  };
  return (
    <div className="absolute right-0 top-3 z-20 flex flex-col items-end gap-2">
      <div className="flex items-center gap-1.5">
        <ToolBtn label="Lyrics timing" on={open === "timing" || offset !== 0} onClick={() => setOpen(open === "timing" ? null : "timing")}>
          <Timer className="size-4" />
        </ToolBtn>
        <ToolBtn label="Lyric card" on={false} onClick={() => (window.dispatchEvent(new Event("glint-lyrics-pick")), setOpen(null))}>
          <ImageDown className="size-4" />
        </ToolBtn>
        <ToolBtn label="Report lyrics" on={open === "report"} onClick={() => setOpen(open === "report" ? null : "report")}>
          <Flag className="size-4" />
        </ToolBtn>
      </div>
      <AnimatePresence>
        {open === "timing" && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="w-72 rounded-2xl bg-[#1c1c1f]/95 p-4 shadow-2xl ring-1 ring-white/10 backdrop-blur-xl">
            <p className="text-sm font-semibold">Lyrics timing</p>
            <p className="mt-0.5 text-xs text-white/50">Lines early or late? Nudge them, or click the line being sung.</p>
            <div className="mt-3 flex items-center gap-2">
              <button onClick={() => nudge(-0.5)} className="grid h-9 w-11 place-items-center rounded-lg bg-white/[0.08] text-sm font-semibold hover:bg-white/[0.14]">−</button>
              <span className="flex-1 text-center text-sm font-semibold tabular-nums">{offset > 0 ? "+" : ""}{offset.toFixed(1)} s</span>
              <button onClick={() => nudge(0.5)} className="grid h-9 w-11 place-items-center rounded-lg bg-white/[0.08] text-sm font-semibold hover:bg-white/[0.14]">+</button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button onClick={() => (window.dispatchEvent(new Event("glint-lyrics-tapsync")), setOpen(null))} className="h-9 rounded-lg bg-white text-xs font-semibold text-black hover:bg-white/90">Tap to sync</button>
              <button onClick={() => (setOffset(0), setLyricsOffset(t.id, 0))} className="h-9 rounded-lg bg-white/[0.08] text-xs font-semibold hover:bg-white/[0.14]">Reset</button>
            </div>
          </motion.div>
        )}
        {open === "report" && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="w-[380px] rounded-3xl bg-[#1c1c1f]/95 p-5 shadow-2xl ring-1 ring-white/10 backdrop-blur-xl">
            <p className="text-lg font-bold">Report lyrics</p>
            <p className="mt-0.5 truncate text-sm text-white/45">{t.title} · {t.artist}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {([["wrong-song", "Wrong song"], ["wrong-words", "Wrong words"], ["out-of-sync", "Out of sync"]] as const).map(([v, label]) => (
                <button key={v} onClick={() => setReason(v)} className={clsx("h-10 rounded-xl px-4 text-sm font-semibold transition", reason === v ? "bg-white text-black" : "bg-white/[0.08] text-white/85 hover:bg-white/[0.14]")}>
                  {label}
                </button>
              ))}
            </div>
            <input value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Add a detail (optional)" maxLength={300} className="mt-4 h-11 w-full rounded-xl bg-white/[0.06] px-4 text-sm outline-none ring-1 ring-inset ring-white/10 placeholder:text-white/35 focus:ring-white/25" />
            <button disabled={!reason || sent} onClick={send} className="mt-4 h-12 w-full rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90 disabled:bg-white/20 disabled:text-white/50">
              {sent ? "Thanks, got it" : "Send report"}
            </button>
            <p className="mt-2 text-center text-[11px] text-white/35">Wrong song / words: Glint tries another version. Out of sync: opens the timing.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ToolBtn({ label, on, onClick, children }: { label: string; on: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className={clsx("grid size-9 place-items-center rounded-xl backdrop-blur transition", on ? "bg-white text-black" : "bg-white/10 text-white/75 hover:bg-white/20 hover:text-white")}>
      {children}
    </button>
  );
}
