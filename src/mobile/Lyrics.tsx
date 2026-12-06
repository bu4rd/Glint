import clsx from "clsx";
import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { lyricsOffset, useLyrics } from "../lib/lyrics";
import { seek, usePlayhead } from "../lib/player";
import type { Track } from "../lib/types";

export function Lyrics({ t }: { t: Track }) {
  const { lyrics, loading } = useLyrics(t);
  const time = usePlayhead((s) => s.time);
  const box = useRef<HTMLDivElement>(null);
  const offset = useMemo(() => lyricsOffset(t.id), [t.id]);
  const lines = lyrics?.synced ? lyrics.lines.filter((l) => l.text.trim()) : [];
  let active = -1;
  for (let i = 0; i < lines.length && lines[i].time + offset <= time + 0.2; i++) active = i;

  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-line="${active}"]`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [active]);

  if (loading)
    return (
      <div className="grid h-full place-items-center">
        <Loader2 className="size-6 animate-spin text-white/50" />
      </div>
    );
  if (!lyrics) return <p className="grid h-full place-items-center text-center text-[20px] font-bold text-white/60">No lyrics for this one</p>;
  if (!lyrics.synced)
    return (
      <div className="h-full overflow-y-auto py-4">
        {lyrics.text.split("\n").map((line, i) => (
          <p key={i} className="min-h-4 text-[22px] font-bold leading-snug text-white/85">
            {line}
          </p>
        ))}
      </div>
    );
  return (
    <div ref={box} className="h-full overflow-y-auto py-[30%] [mask-image:linear-gradient(transparent,#000_18%,#000_82%,transparent)]">
      {lines.map((l, i) => (
        <button
          key={i}
          data-line={i}
          onClick={() => seek(Math.max(0, l.time + offset))}
          className={clsx("block w-full py-1.5 text-left text-[24px] font-extrabold leading-tight tracking-[-0.01em] transition-colors duration-300", i === active ? "text-white" : i < active ? "text-white/35" : "text-white/45")}
        >
          {l.text}
        </button>
      ))}
    </div>
  );
}
