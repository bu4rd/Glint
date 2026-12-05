import { X } from "lucide-react";
import clsx from "clsx";
import { Cover } from "./Cover";
import { ArtistLinks } from "./ArtistLinks";
import { SaveButton } from "./SaveSheet";
import { playAt, setNowPlayingOpen, usePlayer, usePlayhead } from "../lib/player";
import { useLyrics, type Line } from "../lib/lyrics";
import { useCoverColor } from "../lib/color";
import { useSettings } from "../lib/settings";
import type { Track } from "../lib/types";

function LyricsCard({ t }: { t: Track }) {
  const { lyrics } = useLyrics(t);
  const color = useCoverColor(t.cover, t.album || t.title);
  const lines: Line[] = lyrics?.synced ? lyrics.lines.filter((l) => l.text) : [];
  const at = usePlayhead((s) => Math.max(0, lines.filter((l) => l.time <= s.time).length - 1));
  const preview = lyrics?.synced
    ? lines.slice(at, at + 6).map((l) => l.text)
    : lyrics
      ? lyrics.text
          .split("\n")
          .filter((l) => l.trim())
          .slice(0, 6)
      : [];
  if (!preview.length) return null;
  return (
    <div className="mt-5 overflow-hidden rounded-xl p-4" style={{ background: color }}>
      <div className="flex items-center justify-between">
        <p className="text-[15px] font-bold">Lyrics preview</p>
        <button
          onClick={() => setNowPlayingOpen(true)}
          className="rounded-full bg-black/25 px-3 py-1 text-xs font-bold transition hover:scale-[1.04] hover:bg-black/40"
        >
          Show lyrics
        </button>
      </div>
      <div className="mt-3 space-y-1.5">
        {preview.map((line, i) => (
          <p key={`${at}-${i}`} className={clsx("text-lg font-bold leading-snug", lyrics?.synced && i > 0 ? "text-black/45" : "text-white")}>
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}

export function NowPanel() {
  const t = usePlayer((s) => s.current());
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const set = useSettings((s) => s.set);
  if (!t) return null;
  const next = queue[index + 1];
  return (
    <aside className="m-2 ml-0 hidden w-[340px] shrink-0 flex-col overflow-y-auto rounded-2xl bg-white/[0.035] p-4 xl:flex">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[15px] font-bold">Now playing</p>
        <button
          onClick={() => set({ nowPanel: false })}
          aria-label="Close"
          className="grid size-8 place-items-center rounded-full text-white/60 transition hover:bg-white/[0.08] hover:text-white"
        >
          <X className="size-4" />
        </button>
      </div>
      <button onClick={() => setNowPlayingOpen(true)} className="mt-3 block w-full" aria-label="Open now playing">
        <Cover src={t.cover} seed={t.album || t.title} className="aspect-square w-full" rounded="rounded-xl" mark={false} />
      </button>
      <div className="mt-4 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-2xl font-bold">{t.title}</p>
          <p className="truncate text-[15px] text-muted">
            <ArtistLinks t={t} />
          </p>
        </div>
        {t.kind !== "radio" && <SaveButton track={t} size="size-6" className="mt-1.5" />}
      </div>
      <LyricsCard key={t.id} t={t} />
      {next && (
        <div className="mt-5 rounded-xl bg-white/[0.04] p-3">
          <p className="px-1 text-[15px] font-bold">Next in queue</p>
          <button onClick={() => playAt(index + 1)} className="mt-2 flex w-full items-center gap-3 rounded-lg p-1 text-left transition hover:bg-white/[0.06]">
            <Cover src={next.cover} seed={next.album || next.title} className="size-12 shrink-0" rounded="rounded-md" mark={false} />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold">{next.title}</span>
              <span className="block truncate text-[13px] text-muted">{next.artist}</span>
            </span>
          </button>
        </div>
      )}
    </aside>
  );
}
