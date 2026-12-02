import { openMenu } from "./ContextMenu";
import { trackMenu } from "../lib/menus";
import { ArtistLinks } from "./ArtistLinks";
import { Heart, ListMusic, Orbit, SlidersHorizontal, Loader2, Maximize2, Mic2, Pause, Play, Radio, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume1, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { Cover } from "./Cover";
import { SoundPanel } from "./SoundPanel";
import { useFx } from "../lib/effects";
import { GlintMark } from "./Logo";
import { Slider } from "./Slider";
import { Popover } from "./Popover";
import { cycleRepeat, next, playAt, prev, removeFromQueue, seek, setNowPlayingOpen, setVolume, toggle, toggleMute, toggleShuffle, toggleSpatial, usePlayer } from "../lib/player";
import { useLibrary } from "../lib/library";
import { fmtTime } from "../lib/types";
import { go } from "../lib/settings";
import { useCoverColor } from "../lib/color";

export function PlayerBar() {
  const t = usePlayer((s) => s.current());
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const time = usePlayer((s) => s.time);
  const duration = usePlayer((s) => s.duration);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const spatial = usePlayer((s) => s.spatial);
  const liked = useLibrary((s) => (t ? s.liked.includes(t.id) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);
  const [queueOpen, setQueueOpen] = useState(false);
  const [soundOpen, setSoundOpen] = useState(false);
  // Q opens / closes the queue
  useEffect(() => {
    const toggleQueue = () => setQueueOpen((o) => !o);
    window.addEventListener("glint-toggle-queue", toggleQueue);
    return () => window.removeEventListener("glint-toggle-queue", toggleQueue);
  }, []);
  // lit while any effect is on
  const fxActive = useFx((s) => s.eqOn || s.reverb || s.speed !== 1 || s.pitch !== 0);
  const color = useCoverColor(t?.cover, t?.album || t?.title);
  if (!t) return null;
  const radio = t.kind === "radio";
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="relative z-30 px-4 pb-4">
      <div className="relative grid h-[80px] grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] items-center gap-6 rounded-[22px] bg-[#111114] px-3 pr-4 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.8)] ring-1 ring-inset ring-white/[0.07]">
        {/* the song's colour, softly behind the cover. Clipped in its own layer: the bar itself must not
            clip, or the queue and sound panels that open above it get cut off. */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[22px]">
          <div className="absolute -left-10 -top-16 h-48 w-[45%] opacity-[0.22] blur-3xl transition-[background] duration-700" style={{ background: `radial-gradient(closest-side, ${color}, transparent)` }} />
          <div className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />
        </div>
        <div className="flex min-w-0 items-center gap-3" onContextMenu={(e) => t.kind !== "radio" && openMenu(e, trackMenu(t))}>
          <button onClick={() => setNowPlayingOpen(true)} className="focus-ring group relative shrink-0 rounded-xl" aria-label="Open now playing">
            <Cover src={t.cover} seed={t.album || t.title} className="size-14 shadow-lg shadow-black/50" rounded="rounded-xl" />
            <span className="absolute inset-0 grid place-items-center rounded-xl bg-black/50 opacity-0 transition group-hover:opacity-100">
              <Maximize2 className="size-4" />
            </span>
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold hover:underline">{t.title}</p>
            <p className="flex items-center gap-1.5 truncate text-xs text-white/60">
              {t.explicit && <span className="grid size-3.5 shrink-0 place-items-center rounded-[3px] bg-white/25 text-[9px] font-bold text-black">E</span>}
              <ArtistLinks t={t} />
            </p>
          </div>
          {!radio && (
            <button onClick={() => toggleLike(t)} aria-label={liked ? "Unlike" : "Like"} className={clsx("ml-1 shrink-0 rounded-lg p-1.5 transition hover:bg-white/[0.07]", liked ? "text-white" : "text-faint hover:text-white")}>
              <Heart className={clsx("size-4", liked && "fill-white")} />
            </button>
          )}
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-4">
            <Ctl label={shuffle === "smart" ? "Smart shuffle (click to turn off)" : shuffle === "on" ? "Shuffle (click for smart shuffle)" : "Shuffle"} on={shuffle !== "off"} onClick={toggleShuffle} disabled={radio}>
              <Shuffle className="size-4" />
              {shuffle === "smart" && <GlintMark className="absolute -right-0.5 top-0 size-2.5 text-white" />}
            </Ctl>
            <Ctl label="Previous" onClick={prev}>
              <SkipBack className="size-5 fill-current" />
            </Ctl>
            <button onClick={toggle} aria-label={playing ? "Pause" : "Play"} className="focus-ring grid size-9 place-items-center rounded-full bg-white text-black transition hover:scale-105 active:scale-95">
              {buffering ? <Loader2 className="size-4 animate-spin" /> : playing ? <Pause className="size-4 fill-black stroke-[2.5]" /> : <Play className="ml-0.5 size-4 fill-black" />}
            </button>
            <Ctl label="Next" onClick={() => next()}>
              <SkipForward className="size-5 fill-current" />
            </Ctl>
            <Ctl label={`Repeat: ${repeat}`} on={repeat !== "off"} onClick={cycleRepeat} disabled={radio}>
              {repeat === "one" ? <Repeat1 className="size-4" /> : <Repeat className="size-4" />}
            </Ctl>
          </div>
          {radio ? (
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              <span className="size-1.5 rounded-full bg-red-400" /> Live
            </p>
          ) : (
            <div className="flex w-full max-w-[640px] items-center gap-2 text-[11px] tabular-nums text-white/60">
              <span className="w-10 text-right">{fmtTime(time)}</span>
              <Slider value={time} max={duration || 1} onCommit={seek} className="flex-1" hint={fmtTime} fill={`linear-gradient(90deg, color-mix(in oklab, ${color} 70%, white), white)`} />
              <span className="w-10">{fmtTime(duration)}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-1">
          <div className="relative" data-sound-toggle>
            <Ctl label="Sound: equalizer, speed & pitch" on={soundOpen || fxActive} onClick={() => setSoundOpen((o) => !o)}>
              <SlidersHorizontal className="size-4" />
            </Ctl>
            <SoundPanel open={soundOpen} onClose={() => setSoundOpen(false)} />
          </div>
          <Ctl label={spatial ? "3D audio on (best with headphones)" : "3D audio"} on={spatial} onClick={toggleSpatial} disabled={radio}>
            <Orbit className="size-4" />
          </Ctl>
          <Ctl label="Lyrics" onClick={() => setNowPlayingOpen(true)} disabled={radio}>
            {radio ? <Radio className="size-4" /> : <Mic2 className="size-4" />}
          </Ctl>
          <div className="relative">
            <Ctl label="Queue" on={queueOpen} onClick={() => setQueueOpen((o) => !o)}>
              <ListMusic className="size-4" />
            </Ctl>
            <Queue open={queueOpen} onClose={() => setQueueOpen(false)} />
          </div>
          <Ctl label={muted ? "Unmute" : "Mute"} onClick={toggleMute}>
            <VolIcon className="size-4" />
          </Ctl>
          <Slider value={muted ? 0 : volume} max={1} onChange={setVolume} className="w-24" />
        </div>
      </div>
    </div>
  );
}

function Queue({ open, onClose }: { open: boolean; onClose(): void }) {
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const shuffle = usePlayer((s) => s.shuffle);
  return (
    <Popover open={open} onClose={onClose} className="!bottom-12 !top-auto w-96 origin-bottom-right">
      <div className="flex items-center justify-between px-2 pb-2 pt-1">
        <p className="text-xs font-semibold text-muted">Up next · {Math.max(0, queue.length - index - 1)}</p>
        {shuffle === "smart" && (
          <p className="flex items-center gap-1 text-[11px] font-semibold text-white/80">
            <GlintMark className="size-3" /> Smart shuffle
          </p>
        )}
      </div>
      <div className="max-h-96 overflow-y-auto">
        {queue.map((q, i) => (
          <div key={`${q.id}-${i}`} className={clsx("group flex items-center gap-3 rounded-xl px-2 py-1.5", i === index ? "bg-white/[0.07]" : "hover:bg-white/[0.04]", i < index && "opacity-45")}>
            <button onClick={() => playAt(i)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <Cover src={q.cover} seed={q.album} className="size-9" rounded="rounded-lg" mark={false} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{q.title}</span>
                <span className="flex items-center gap-1 truncate text-xs text-muted">
                  {q.recommended && <GlintMark className="size-3 shrink-0 text-white/80" />}
                  <span className="truncate">{q.recommended ? `Recommended · ${q.artist}` : q.artist}</span>
                </span>
              </span>
            </button>
            {i !== index && (
              <button onClick={() => removeFromQueue(i)} aria-label="Remove from queue" className="rounded-md p-1 text-faint opacity-0 transition hover:text-white group-hover:opacity-100">
                <X className="size-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
    </Popover>
  );
}

function Ctl({ label, onClick, on, disabled, children }: { label: string; onClick(): void; on?: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={clsx(
        "focus-ring relative grid size-8 place-items-center transition hover:scale-105 disabled:pointer-events-none disabled:opacity-30",
        on ? "text-white" : "text-white/65 hover:text-white",
      )}
    >
      {children}
      {on && <span className="absolute -bottom-1 size-1 rounded-full bg-white" />}
    </button>
  );
}
