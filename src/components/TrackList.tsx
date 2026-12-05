import { useSettings } from "../lib/settings";
import { openMenu } from "./ContextMenu";
import { trackMenu } from "../lib/menus";
import { ArtistLinks } from "./ArtistLinks";
import { MoreHorizontal, Pause, Play } from "lucide-react";
import clsx from "clsx";
import { Cover } from "./Cover";
import { addToQueue, playTracks, toggle, usePlayer } from "../lib/player";
import { likedSet, useLibrary } from "../lib/library";
import { fmtTime, type Track } from "../lib/types";
import { isStreamed, sources } from "../lib/sources";
import { SaveButton } from "./SaveSheet";
import { allowed, useBlocked } from "../lib/blocked";

export function TrackList({
  tracks,
  showCover = false,
  showAlbum = false,
  compact = false,
  playlistId,
}: {
  tracks: Track[];
  showCover?: boolean;
  showAlbum?: boolean;
  compact?: boolean;
  playlistId?: string;
}) {
  useBlocked((s) => s.ids);
  tracks = allowed(tracks);
  return (
    <div className="flex flex-col">
      {tracks.map((t, i) => (
        <Row key={t.id} t={t} i={i} tracks={tracks} showCover={showCover} showAlbum={showAlbum} compact={compact} playlistId={playlistId} />
      ))}
    </div>
  );
}

function Row({
  t,
  i,
  tracks,
  showCover,
  showAlbum,
  compact,
  playlistId,
}: {
  t: Track;
  i: number;
  tracks: Track[];
  showCover: boolean;
  showAlbum: boolean;
  compact: boolean;
  playlistId?: string;
}) {
  const isCur = usePlayer((s) => s.current()?.id === t.id);
  const playing = usePlayer((s) => s.playing && s.current()?.id === t.id);
  const liked = useLibrary((s) => likedSet(s.liked).has(t.id));

  return (
    <div
      onDoubleClick={() => (useSettings.getState().doubleClick === "queue" ? addToQueue(t) : playTracks(tracks, i))}
      onContextMenu={(e) => openMenu(e, trackMenu(t, { playlistId }))}
      onMouseEnter={() => isStreamed(t) && sources.warm(t.id)}
      className={clsx(
        "group grid items-center gap-3 rounded-xl px-2 transition",
        compact ? "h-11" : "h-14",
        isCur ? "bg-white/[0.07]" : "hover:bg-white/[0.04]",
      )}
      style={{ gridTemplateColumns: `28px minmax(0,1fr) ${showAlbum ? "minmax(0,0.8fr)" : ""} 28px 48px 28px` }}
    >
      <button
        onClick={() => (isCur ? toggle() : playTracks(tracks, i))}
        className="focus-ring grid size-7 cursor-pointer place-items-center rounded text-xs tabular-nums text-faint"
        aria-label={`${isCur && playing ? "Pause" : "Play"} ${t.title}`}
      >
        <TrackNumber number={i + 1} active={isCur} playing={playing} />
      </button>
      <div className="flex min-w-0 items-center gap-3">
        {showCover && <Cover src={t.cover} seed={t.album} className="size-9 shrink-0" rounded="rounded-lg" mark={false} />}
        <div className="min-w-0">
          <p className={clsx("truncate text-sm font-medium", isCur && "text-accent")}>{t.title}</p>
          {!compact && (
            <p className="truncate text-xs text-muted">
              <ArtistLinks t={t} />
            </p>
          )}
        </div>
      </div>
      {showAlbum && <p className="truncate text-xs text-muted">{t.album}</p>}
      <SaveButton track={t} className={clsx("size-7", !liked && "opacity-0 group-hover:opacity-100")} />
      <span className="text-right text-xs tabular-nums text-muted">{fmtTime(t.duration)}</span>
      <div className="relative">
        <button
          onClick={(e) => openMenu(e, trackMenu(t, { playlistId }))}
          aria-label="More"
          className="grid size-7 place-items-center rounded-md text-faint opacity-0 transition hover:bg-white/[0.07] hover:text-white group-hover:opacity-100"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function EqBars({ className }: { className?: string }) {
  return (
    <span className={clsx("flex h-3 items-end gap-[2px]", className)}>
      {[0.55, 1, 0.7].map((h, i) => (
        <span key={i} className="w-[3px] rounded-sm bg-white" style={{ height: `${h * 100}%` }} />
      ))}
    </span>
  );
}

export function TrackNumber({ number, active, playing }: { number: number; active: boolean; playing: boolean }) {
  const idle = "group-hover:hidden group-focus-within:hidden";
  const hovered = "hidden group-hover:block group-focus-within:block";
  return (
    <>
      {!active && <span className={idle}>{number}</span>}
      {active && playing ? (
        <>
          <EqBars className={idle} />
          <Pause className={clsx("size-3.5 fill-white text-white", hovered)} />
        </>
      ) : (
        <Play className={clsx("size-3.5 fill-white text-white", !active && hovered)} />
      )}
    </>
  );
}

export function TrackPlayCover({ t, className, playing }: { t: Track; className: string; playing?: boolean }) {
  return (
    <span className={clsx("relative shrink-0", className)}>
      <Cover src={t.cover} seed={t.album || t.title} className="size-full" rounded="rounded-md" mark={false} />
      <span
        aria-hidden="true"
        className="absolute inset-0 grid place-items-center rounded-md bg-black/55 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {playing ? <Pause className="size-4 fill-white" /> : <Play className="size-4 fill-white" />}
      </span>
    </span>
  );
}
