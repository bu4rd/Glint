import { Loader2, Mic2, Pause, Play, Search as SearchIcon, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { Heading, MediaCard, Shelf, TrackTile } from "../components/Shelf";
import { useSettings } from "../lib/settings";
import { sources, sourcesAvailable, toTrack, useQuery } from "../lib/sources";
import { openRef, playRef, refOf, warmRef } from "../lib/collections";
import { Cover } from "../components/Cover";
import { Snippet } from "../components/SearchBox";
import { playSong, toggle, usePlayer } from "../lib/player";
import { useRememberSearch } from "../lib/searches";
import { isSpotifyLink, openSpotifyImport } from "../components/SpotifyImport";

export function Search() {
  // one catalog: YouTube Music and SoundCloud together
  const source = "all" as const;
  const [input, setInput] = useState(() => sessionStorage.getItem("glint-search") ?? "");
  const [query, setQuery] = useState(input.trim());
  const [more, setMore] = useState(false);

  useEffect(() => {
    sessionStorage.setItem("glint-search", input);
    const t = setTimeout(() => setQuery(input.trim()), 400);
    return () => clearTimeout(t);
  }, [input]);
  useEffect(() => setMore(false), [query, source]);
  // a search started from the title bar while this page is open
  useEffect(() => {
    const pick = () => setInput(sessionStorage.getItem("glint-search") ?? "");
    window.addEventListener("glint-search", pick);
    return () => window.removeEventListener("glint-search", pick);
  }, []);

  useRememberSearch(query);
  const res = useQuery(query && sourcesAvailable() ? `search:${source}:${query}` : null, () => sources.search(query, source));
  const tracks = useMemo(() => (res.data?.tracks ?? []).map(toTrack), [res.data]);
  const r = res.data;
  const nothing = r && !tracks.length && !r.artists.length && !r.albums.length && !r.playlists.length;

  return (
    <div className="h-full overflow-y-auto px-6 pb-10 pt-6">
      <div className="mb-8 flex flex-wrap items-center gap-3">
        <label className="flex h-12 w-full max-w-xl items-center gap-3 rounded-xl bg-white/[0.06] px-4 ring-1 ring-inset ring-white/10 focus-within:ring-accent/60">
          {res.loading ? <Loader2 className="size-5 animate-spin text-faint" /> : <SearchIcon className="size-5 text-faint" />}
          <input autoFocus value={input} onChange={(e) => (isSpotifyLink(e.target.value) ? (openSpotifyImport(e.target.value), setInput("")) : setInput(e.target.value))} placeholder="Songs, artists, a link, or a line of lyrics you heard" className="w-full bg-transparent text-[15px] outline-none placeholder:text-faint" />
          {input && (
            <button onClick={() => setInput("")} aria-label="Clear search" className="text-faint hover:text-white">
              <X className="size-4" />
            </button>
          )}
        </label>
      </div>

      {!sourcesAvailable() ? (
        <p className="py-20 text-center text-sm text-muted">YouTube Music and SoundCloud need the Glint desktop app (npm run dev), not the browser preview.</p>
      ) : !query ? (
        <div className="py-20 text-center">
          <Mic2 className="mx-auto size-8 text-white/30" />
          <p className="mt-4 text-[15px] font-semibold">Heard a song but don't know its name?</p>
          <p className="mt-1 text-sm text-muted">Type a line of the lyrics — Glint finds the song and plays it. Titles, artists and YouTube / SoundCloud links work too.</p>
        </div>
      ) : res.error ? (
        <p className="py-20 text-center text-sm text-muted">Search failed: {res.error}</p>
      ) : nothing ? (
        <p className="py-20 text-center text-sm text-muted">Nothing found for “{query}”.</p>
      ) : (
        r && (
          <>
            {r.lyrics && r.lyrics.length > 0 && <LyricsHero matches={r.lyrics} query={query} />}
            {tracks.length > 0 && (
              <section className="mb-10">
                <Heading
                  accent="songs"
                  action={tracks.length > 8 && <button onClick={() => setMore((m) => !m)} className="text-[13px] font-semibold text-muted hover:text-white">{more ? "Show less" : "Show all"}</button>}
                >
                  Top
                </Heading>
                <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                  {tracks.slice(0, more ? 40 : 8).map((t, i) => (
                    <TrackTile key={t.id} t={t} list={[t]} i={0} />
                  ))}
                </div>
              </section>
            )}
            {r.artists.length > 0 && (
              <Shelf title="Artists">
                {r.artists.map((a) => (
                  <MediaCard key={a.id} cover={a.cover} seed={a.title} title={a.title} sub="Artist" round onOpen={() => openRef(refOf(a))} onHover={() => warmRef(a)} />
                ))}
              </Shelf>
            )}
            {r.albums.length > 0 && (
              <Shelf title="Albums">
                {r.albums.map((a) => (
                  <MediaCard key={a.id} cover={a.cover} seed={a.title} title={a.title} sub={a.sub} onOpen={() => openRef(refOf(a))} onHover={() => warmRef(a)} onPlay={() => playRef(refOf(a))} />
                ))}
              </Shelf>
            )}
            {r.playlists.length > 0 && (
              <Shelf title="Playlists">
                {r.playlists.map((a) => (
                  <MediaCard key={a.id} cover={a.cover} seed={a.title} title={a.title} sub={a.sub} onOpen={() => openRef(refOf(a))} onHover={() => warmRef(a)} onPlay={() => playRef(refOf(a))} />
                ))}
              </Shelf>
            )}
          </>
        )
      )}
    </div>
  );
}

/** "Found by lyrics": the song whose lyrics contain what you typed, big, with a play button. */
function LyricsHero({ matches, query }: { matches: LyricMatch[]; query: string }) {
  const [top, ...rest] = matches;
  const t = toTrack(top.track);
  const isCur = usePlayer((s) => s.current()?.id === t.id);
  const playing = usePlayer((s) => s.playing);
  return (
    <section className="mb-10">
      <p className="mb-3 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
        <Mic2 className="size-3.5" /> Found by lyrics
      </p>
      <div className="flex items-center gap-6 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-inset ring-white/[0.07]">
        <Cover src={top.cover} seed={top.title} className="size-32 shrink-0 shadow-xl shadow-black/40" rounded="rounded-xl" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-3xl font-bold tracking-[-0.03em]">{top.title}</h2>
          <p className="mt-0.5 truncate text-[15px] text-white/70">{top.artist}</p>
          {top.snippet && <Snippet text={top.snippet} query={query} className="mt-3 line-clamp-2 text-sm leading-relaxed text-white/55" />}
          {rest.length > 0 && <p className="mt-3 truncate text-xs text-muted">Also: {rest.map((m) => `${m.title} — ${m.artist}`).join(" · ")}</p>}
        </div>
        <button
          onClick={() => (isCur ? toggle() : playSong(t))}
          aria-label={isCur && playing ? "Pause" : "Play"}
          className="mr-2 grid size-14 shrink-0 place-items-center rounded-full bg-white text-black shadow-lg transition hover:scale-105"
        >
          {isCur && playing ? <Pause className="size-6 fill-black" /> : <Play className="ml-1 size-6 fill-black" />}
        </button>
      </div>
    </section>
  );
}
