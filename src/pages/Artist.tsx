import { Disc3, Loader2, Pause, Play } from "lucide-react";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { Cover } from "../components/Cover";
import { Heading, MediaCard, Shelf } from "../components/Shelf";
import { TrackList } from "../components/TrackList";
import { artistMedia, loadArtist, loadRelease, releaseTracks, RELEASE_LABELS, type Artist, type Release, type ReleaseKind } from "../lib/artistCatalog";
import { useBlocked } from "../lib/blocked";
import { playTracks, toggle, usePlayer } from "../lib/player";
import { go } from "../lib/settings";
import { useQuery } from "../lib/sources";
import { plural, type Track } from "../lib/types";

const RELEASE_FILTERS = { all: "All", album: "Albums", ep: "EPs", single: "Singles" };

export function ReleaseShelf({ artist, releases, filters = false }: { artist: Artist; releases: Release[]; filters?: boolean }) {
  const [picked, setPicked] = useState<ReleaseKind | "all">("all");
  const active = usePlayer((s) => s.current());
  if (!releases.length) return <p className="text-sm text-muted">No releases yet.</p>;
  const kinds = new Set(releases.map((r) => r.kind));
  const filter = filters && picked !== "all" && kinds.has(picked) ? picked : "all";
  const visible = filter === "all" ? releases : releases.filter((r) => r.kind === filter);
  return (
    <Shelf
      title="Discography"
      action={filters && kinds.size > 1 && (
        <div role="group" aria-label="Filter discography" className="flex flex-wrap justify-end gap-1">
          {(Object.keys(RELEASE_FILTERS) as (ReleaseKind | "all")[]).filter((kind) => kind === "all" || kinds.has(kind)).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setPicked(kind)}
              aria-pressed={kind === filter}
              className={clsx(
                "focus-ring rounded-full px-3 py-1.5 text-xs font-semibold transition",
                kind === filter ? "bg-white/[0.12] text-white" : "text-muted hover:bg-white/[0.06] hover:text-white",
              )}
            >
              {RELEASE_FILTERS[kind]}
            </button>
          ))}
        </div>
      )}
    >
      {visible.map((release) => (
        <MediaCard
          key={release.id}
          cover={artistMedia(release.cover ?? artist.avatar)}
          seed={release.title}
          title={release.title}
          sub={`${RELEASE_LABELS[release.kind]} · ${new Date(release.publishedAt).getFullYear()}`}
          active={active?.kind === "glint" && active.albumId === release.id}
          onOpen={() => go({ page: "artist-release", id: release.id })}
          onPlay={() => playTracks(releaseTracks(artist, release), 0, { shuffle: false })}
        />
      ))}
    </Shelf>
  );
}

function CatalogStatus({ error }: { error: string | null }) {
  return (
    <div className="grid h-full place-items-center px-6 text-sm text-muted">
      {error ?? <Loader2 className="size-5 animate-spin" role="status" aria-label="Loading" />}
    </div>
  );
}

export function ArtistPage({ handle }: { handle: string }) {
  const { data, error } = useQuery(`artist-profile:${handle}`, () => loadArtist(handle), 0);
  const [expanded, setExpanded] = useState(false);
  const blocked = useBlocked((s) => s.ids);
  const currentArtist = usePlayer((s) => {
    const t = s.current();
    return t?.kind === "glint" ? t.artistId : undefined;
  });
  const playing = usePlayer((s) => s.playing);
  const top = useMemo(() => {
    if (!data) return [];
    const tracks = new Map(data.releases.flatMap((r) => releaseTracks(data.artist, r)).map((t) => [t.id, t]));
    const ranked = data.topTrackIds?.map((id) => tracks.get(`glint:${id}`)) ?? [...tracks.values()].slice(0, 10);
    return ranked.filter((t): t is Track => !!t && !blocked.has(t.id));
  }, [data, blocked]);
  if (!data) return <CatalogStatus error={error} />;
  const { artist, releases } = data;
  const art = artistMedia(artist.avatar ?? releases[0]?.cover ?? null);
  const active = currentArtist === artist.handle;
  const isPlaying = active && playing;
  return (
    <div className="h-full overflow-y-auto px-6 pb-10 pt-5">
      <header className="relative isolate mb-8 overflow-hidden rounded-2xl bg-white/[0.05] ring-1 ring-inset ring-white/[0.08]">
        {art && <img src={art} alt="" className="pointer-events-none absolute inset-0 -z-20 size-full scale-110 object-cover opacity-45 blur-2xl" />}
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 to-black/20" />
        <div className="flex flex-wrap items-end gap-6 p-6 sm:p-8">
          <Cover src={art} seed={artist.name} className="size-28 shrink-0 shadow-xl shadow-black/30 sm:size-36" rounded="rounded-2xl" />
          <div className="min-w-0 flex-1 basis-56">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-white/75"><Disc3 className="size-4" /> Glint artist</p>
            <h1 className="break-words text-4xl font-extrabold tracking-[-0.05em] text-white sm:text-6xl">{artist.name}</h1>
            <p className="mt-2 text-sm text-white/65">@{artist.handle}</p>
          </div>
          {top.length > 0 && (
            <button
              type="button"
              onClick={() => active ? toggle() : playTracks(top, 0, { shuffle: false })}
              className="focus-ring inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-black hover:brightness-110"
            >
              {isPlaying ? <Pause className="size-4 fill-current" /> : <Play className="size-4 fill-current" />}
              {isPlaying ? "Pause artist" : "Play artist"}
            </button>
          )}
        </div>
      </header>
      {top.length > 0 && (
        <section className="mb-8 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-inset ring-white/[0.07] sm:p-5" aria-label="Top songs">
          <Heading
            action={top.length > 5 && (
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
                className="focus-ring rounded-md px-2 py-1 text-sm font-semibold text-muted hover:text-white"
              >
                {expanded ? "Show fewer" : "Show more"}
              </button>
            )}
          >
            Top songs
          </Heading>
          <TrackList tracks={expanded ? top : top.slice(0, 5)} showCover showAlbum compact />
        </section>
      )}
      <ReleaseShelf artist={artist} releases={releases} filters />
      {artist.bio && (
        <section className="mt-8 max-w-3xl">
          <h2 className="mb-2 text-xl font-bold">About</h2>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-white/65">{artist.bio}</p>
        </section>
      )}
    </div>
  );
}

export function ArtistReleasePage({ id }: { id: string }) {
  const { data, error } = useQuery(`artist-release:${id}`, () => loadRelease(id), 0);
  if (!data) return <CatalogStatus error={error} />;
  const { artist, release } = data;
  const tracks = releaseTracks(artist, release);
  return (
    <div className="h-full overflow-y-auto px-6 pb-10 pt-5">
      <header className="mb-6 flex flex-wrap items-end gap-6 rounded-2xl bg-white/[0.05] p-6 ring-1 ring-inset ring-white/[0.08]">
        <Cover src={artistMedia(release.cover ?? artist.avatar)} seed={release.title} className="size-32 shrink-0 sm:size-40" rounded="rounded-xl" />
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-sm font-semibold text-muted">{RELEASE_LABELS[release.kind]}</p>
          <h1 className="my-2 break-words text-4xl font-extrabold tracking-[-0.05em] sm:text-5xl">{release.title}</h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <button onClick={() => go({ page: "artist", id: artist.handle })} className="font-bold text-white hover:underline">{artist.name}</button>
            <span>{new Date(release.publishedAt).getFullYear()}</span>
            <span>{plural(tracks.length, "track")}</span>
          </div>
        </div>
      </header>
      <button onClick={() => playTracks(tracks, 0, { shuffle: false })} className="mb-4 inline-flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-black hover:brightness-110">
        <Play className="size-4 fill-current" /> Play release
      </button>
      <TrackList tracks={tracks} />
    </div>
  );
}
