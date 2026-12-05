import { useSettings } from "../lib/settings";
import { openMenu } from "./ContextMenu";
import { trackMenu } from "../lib/menus";
import { ArtistLinks } from "./ArtistLinks";
import { Disc3, ExternalLink, Heart, ListEnd, ListPlus, MoreHorizontal, Pause, Play, Radio, Trash2, FolderOpen, User } from "lucide-react";
import { useState } from "react";
import clsx from "clsx";
import { Cover } from "./Cover";
import { Popover } from "./Popover";
import { addToQueue, playNext, playSong, playTracks, toggle, usePlayer } from "../lib/player";
import { likedSet, useLibrary } from "../lib/library";
import { fmtTime, type Track } from "../lib/types";
import { go } from "../lib/settings";
import { isStreamed, sources } from "../lib/sources";
import { likeOrSave } from "./SaveSheet";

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
  const [menu, setMenu] = useState(false);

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
      <button
        onClick={(e) => likeOrSave(e, t)}
        aria-label={liked ? "Add to playlist" : "Like"}
        className={clsx(
          "grid size-7 place-items-center rounded-md transition",
          liked ? "text-white" : "text-faint opacity-0 hover:text-white group-hover:opacity-100",
        )}
      >
        <Heart className={clsx("size-3.5", liked && "fill-white")} />
      </button>
      <span className="text-right text-xs tabular-nums text-muted">{fmtTime(t.duration)}</span>
      <div className="relative">
        <button
          onClick={() => setMenu((m) => !m)}
          aria-label="More"
          className="grid size-7 place-items-center rounded-md text-faint opacity-0 transition hover:bg-white/[0.07] hover:text-white group-hover:opacity-100"
        >
          <MoreHorizontal className="size-4" />
        </button>
        <Popover open={menu} onClose={() => setMenu(false)} className="!top-8 w-56">
          <TrackMenu t={t} close={() => setMenu(false)} />
        </Popover>
      </div>
    </div>
  );
}

export function TrackMenu({ t, close }: { t: Track; close(): void }) {
  const playlists = useLibrary((s) => s.playlists);
  const addToPlaylist = useLibrary((s) => s.addToPlaylist);
  const createPlaylist = useLibrary((s) => s.createPlaylist);
  const remove = useLibrary((s) => s.removeTracks);
  const item = (icon: React.ReactNode, label: string, fn: () => void, danger = false) => (
    <button
      key={label}
      onClick={() => (fn(), close())}
      className={clsx(
        "flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-white/[0.06]",
        danger ? "text-red-300" : "text-white/85",
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );
  return (
    <>
      {item(<ListPlus className="size-4" />, "Play next", () => playNext(t))}
      {item(<ListEnd className="size-4" />, "Add to queue", () => addToQueue(t))}
      <div className="my-1 h-px bg-line" />
      <p className="px-2 py-1 text-[11px] font-semibold text-faint">Add to playlist</p>
      {playlists.map((p) => item(<span className="size-4" />, p.name, () => addToPlaylist(p.id, [t])))}
      {item(<span className="size-4 text-center">+</span>, "New playlist", () => createPlaylist(`Playlist ${playlists.length + 1}`, [t]))}
      <div className="my-1 h-px bg-line" />
      {isStreamed(t) && t.artistId && item(<User className="size-4" />, "Go to artist", () => go({ page: "item", id: t.artistId! }))}
      {isStreamed(t) && t.albumId && item(<Disc3 className="size-4" />, "Go to album", () => go({ page: "item", id: t.albumId! }))}
      {isStreamed(t) && item(<Radio className="size-4" />, "Start radio", () => playSong(t))}
      {t.path && window.glint && item(<FolderOpen className="size-4" />, "Show in folder", () => window.glint!.reveal(t.path!))}
      {t.permalink && item(<ExternalLink className="size-4" />, "Open on Audius", () => window.open(t.permalink, "_blank"))}
      {t.kind === "local" && item(<Trash2 className="size-4" />, "Remove from library", () => remove([t.id]), true)}
    </>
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
