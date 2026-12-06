import clsx from "clsx";
import { motion, useDragControls } from "framer-motion";
import { Cast, ChevronDown, Heart, Loader2, Mic2, Moon, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, SlidersHorizontal } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Cover } from "../components/Cover";
import { useCoverColor } from "../lib/color";
import { useLibrary } from "../lib/library";
import { cycleRepeat, next, prev, seek, setNowPlayingOpen, showDevicePicker, toggle, toggleShuffle, usePlayer, usePlayhead } from "../lib/player";
import { hiRes } from "../lib/sources";
import { useFx } from "../lib/effects";
import { Lyrics } from "./Lyrics";
import { openSheet } from "./Sheets";
import { useSleep } from "./sleep";

const clock = (s: number) => {
  const v = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
};

function bars(seed: string, count: number) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return Array.from({ length: count }, (_, i) => {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) ^ i;
    const r = ((h >>> 0) % 1000) / 1000;
    const wave = 0.5 + 0.5 * Math.sin(i / 3.1);
    return 0.22 + 0.78 * (0.55 * r + 0.45 * wave);
  });
}

function Waveform({ id, duration }: { id: string; duration: number }) {
  const time = usePlayhead((s) => s.time);
  const [drag, setDrag] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const heights = useMemo(() => bars(id, 56), [id]);
  const at = (x: number) => {
    const r = box.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - r.left) / r.width));
  };
  const shown = drag ?? (duration > 0 ? time / duration : 0);
  return (
    <div>
      <div
        ref={box}
        className="flex h-14 touch-none items-center gap-[2px]"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(at(e.clientX));
        }}
        onPointerMove={(e) => drag !== null && setDrag(at(e.clientX))}
        onPointerUp={(e) => {
          if (drag !== null && duration > 0) seek(at(e.clientX) * duration);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
      >
        {heights.map((h, i) => (
          <span
            key={i}
            className={clsx("flex-1 rounded-full transition-colors", (i + 0.5) / heights.length <= shown ? "bg-white" : "bg-white/25")}
            style={{ height: `${h * 100}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[12px] font-semibold tabular-nums text-white/55">
        <span>{clock(drag !== null ? drag * duration : time)}</span>
        <span>{clock(duration)}</span>
      </div>
    </div>
  );
}

function Chip({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active?: boolean; onClick(): void }) {
  return (
    <button
      onClick={onClick}
      className={clsx("flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold transition", active ? "bg-accent text-black" : "bg-white/[0.08] text-white")}
    >
      {icon}
      {label}
    </button>
  );
}

export function FullPlayer() {
  const t = usePlayer((s) => s.current());
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const duration = usePlayer((s) => s.duration);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const liked = useLibrary((s) => !!t && s.liked.includes(t.id));
  const toggleLike = useLibrary((s) => s.toggleLike);
  const sleeping = useSleep((s) => !!s.until || s.endOfTrack);
  const shaped = useFx((s) => s.eqOn || s.reverb || s.pitch !== 0 || s.speed !== 1);
  const [lyrics, setLyrics] = useState(false);
  const color = useCoverColor(t?.cover, t?.title);
  const controls = useDragControls();
  if (!t) return null;
  const close = () => setNowPlayingOpen(false);

  return (
    <motion.div
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-bg px-6 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-[calc(env(safe-area-inset-top)+8px)]"
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      exit={{ y: "100%" }}
      transition={{ type: "spring", damping: 32, stiffness: 320 }}
      drag="y"
      dragListener={false}
      dragControls={controls}
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0, bottom: 0.6 }}
      onDragEnd={(_, info) => (info.offset.y > 120 || info.velocity.y > 600) && close()}
    >
      <div className="pointer-events-none absolute inset-0" style={{ background: `radial-gradient(120% 70% at 50% 0%, color-mix(in srgb, ${color} 70%, transparent), transparent 70%)` }} />
      <div className="relative touch-none" onPointerDown={(e) => controls.start(e)}>
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/25" />
        <div className="flex items-center justify-between">
          <button onClick={close} aria-label="Close" className="grid size-10 place-items-center rounded-full bg-white/[0.08]">
            <ChevronDown className="size-5" />
          </button>
          <div className="min-w-0 px-3 text-center">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/60">Playing from</p>
            <p className="truncate text-[14px] font-bold">{t.album || "Your queue"}</p>
          </div>
          <span className="size-10" />
        </div>
      </div>
      {lyrics ? (
        <div className="relative min-h-0 flex-1 py-4">
          <Lyrics t={t} />
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 items-center justify-center py-6" onPointerDown={(e) => controls.start(e)}>
          <Cover src={hiRes(t.cover) ?? t.cover} className="aspect-square max-h-full w-full max-w-[420px] shadow-2xl shadow-black/60" rounded="rounded-3xl" />
        </div>
      )}
      <div className="relative">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <h2 className="truncate text-[26px] font-extrabold tracking-[-0.02em]">{t.title}</h2>
            <p className="truncate text-[16px] text-white/65">{t.artist}</p>
          </div>
          <button onClick={() => toggleLike(t)} aria-label={liked ? "Unlike" : "Like"} className="grid size-11 shrink-0 place-items-center">
            <Heart className={clsx("size-7", liked ? "fill-accent text-accent" : "text-white/80")} />
          </button>
        </div>
        <div className="mt-4">
          <Waveform id={t.id} duration={duration} />
        </div>
        <div className="mt-3 flex items-center justify-between">
          <button onClick={toggleShuffle} aria-label="Shuffle" className={clsx("grid size-11 place-items-center", shuffle !== "off" ? "text-accent" : "text-white/75")}>
            <Shuffle className="size-6" />
          </button>
          <button onClick={prev} aria-label="Previous" className="grid size-14 place-items-center">
            <SkipBack className="size-8 fill-current" />
          </button>
          <button onClick={toggle} aria-label={playing ? "Pause" : "Play"} className="grid size-[76px] place-items-center rounded-full bg-white text-black shadow-xl shadow-black/40">
            {buffering ? <Loader2 className="size-8 animate-spin" /> : playing ? <Pause className="size-8 fill-current" /> : <Play className="ml-1 size-8 fill-current" />}
          </button>
          <button onClick={() => next()} aria-label="Next" className="grid size-14 place-items-center">
            <SkipForward className="size-8 fill-current" />
          </button>
          <button onClick={cycleRepeat} aria-label="Repeat" className={clsx("grid size-11 place-items-center", repeat !== "off" ? "text-accent" : "text-white/75")}>
            {repeat === "one" ? <Repeat1 className="size-6" /> : <Repeat className="size-6" />}
          </button>
        </div>
        <div className="mt-5 flex justify-center gap-2">
          <Chip icon={<Mic2 className="size-4" />} label="Lyrics" active={lyrics} onClick={() => setLyrics(!lyrics)} />
          <Chip icon={<Moon className="size-4" />} label="Sleep" active={sleeping} onClick={() => openSheet("sleep")} />
          <Chip icon={<SlidersHorizontal className="size-4" />} label="Sound" active={shaped} onClick={() => openSheet("sound")} />
          <Chip icon={<Cast className="size-4" />} label="Devices" onClick={showDevicePicker} />
        </div>
      </div>
    </motion.div>
  );
}
