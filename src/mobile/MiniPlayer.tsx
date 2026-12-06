import { Loader2, Pause, Play, SkipForward } from "lucide-react";
import { Cover } from "../components/Cover";
import { next, setNowPlayingOpen, toggle, usePlayer, usePlayhead } from "../lib/player";

export function MiniPlayer() {
  const t = usePlayer((s) => s.current());
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const duration = usePlayer((s) => s.duration);
  const time = usePlayhead((s) => s.time);
  if (!t) return null;
  const progress = duration > 0 ? Math.min(1, time / duration) : 0;
  return (
    <div className="relative mb-1 overflow-hidden rounded-2xl bg-surface-2/95 shadow-lg shadow-black/40 ring-1 ring-inset ring-white/[0.06] backdrop-blur-xl">
      <div className="flex items-center gap-3 p-2 pr-1">
        <button onClick={() => setNowPlayingOpen(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <Cover src={t.cover} className="size-11 shrink-0" rounded="rounded-lg" />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-bold">{t.title}</span>
            <span className="block truncate text-[13px] text-white/55">{t.artist}</span>
          </span>
        </button>
        <button onClick={toggle} aria-label={playing ? "Pause" : "Play"} className="grid size-11 place-items-center">
          {buffering ? <Loader2 className="size-6 animate-spin" /> : playing ? <Pause className="size-6 fill-current" /> : <Play className="size-6 fill-current" />}
        </button>
        <button onClick={() => next()} aria-label="Next" className="grid size-11 place-items-center">
          <SkipForward className="size-6 fill-current" />
        </button>
      </div>
      <div className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-white/10">
        <div className="h-full rounded-full bg-white" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}
