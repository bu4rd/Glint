import { Fragment } from "react";
import clsx from "clsx";
import { go } from "../lib/settings";
import { setNowPlayingOpen } from "../lib/player";
import type { Track } from "../lib/types";

export function ArtistLinks({ t, className }: { t: Pick<Track, "artist" | "artistId" | "artists" | "kind">; className?: string }) {
  const linked = t.kind === "youtube" || t.kind === "soundcloud" || t.kind === "glint";
  const list = t.artists?.length ? t.artists : [{ id: t.artistId ?? null, name: t.artist }];
  const open = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    setNowPlayingOpen(false);
    go({ page: t.kind === "glint" ? "artist" : "item", id });
  };
  return (
    <span className={clsx("truncate", className)}>
      {list.map((a, i) => (
        <Fragment key={`${a.name}-${i}`}>
          {i > 0 && ", "}
          {linked && a.id ? (
            <span role="link" tabIndex={0} onClick={open(a.id)} onDoubleClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === "Enter" && open(a.id!)(e as unknown as React.MouseEvent)} className="cursor-pointer hover:text-white hover:underline">
              {a.name}
            </span>
          ) : (
            a.name
          )}
        </Fragment>
      ))}
    </span>
  );
}
