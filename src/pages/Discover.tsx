import { motion } from "framer-motion";
import { Loader2, Play, X } from "lucide-react";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { Cover } from "../components/Cover";
import { Heading, MediaCard, Shelf, TrackTile } from "../components/Shelf";
import { useLibrary } from "../lib/library";
import { playTracks, usePlayer } from "../lib/player";
import { audius, useAudius } from "../lib/audius";
import { hiRes, sources, sourcesAvailable, toTrack, useQuery } from "../lib/sources";
import { openRef, playRef, refOf, warmRef } from "../lib/collections";
import type { Track } from "../lib/types";

const GENRES: { name: string; q: string; from: string; to: string }[] = [
  { name: "Hip-Hop", q: "hip hop", from: "#f97316", to: "#7c2d12" },
  { name: "Rage", q: "rage rap", from: "#ef4444", to: "#450a0a" },
  { name: "Drill", q: "uk drill", from: "#64748b", to: "#0f172a" },
  { name: "Phonk", q: "phonk", from: "#a855f7", to: "#2e1065" },
  { name: "Pop", q: "pop hits", from: "#ec4899", to: "#500724" },
  { name: "R&B", q: "r&b", from: "#d946ef", to: "#3b0764" },
  { name: "Chill", q: "chill", from: "#06b6d4", to: "#083344" },
  { name: "Lo-fi", q: "lofi beats", from: "#84cc16", to: "#1a2e05" },
  { name: "Sad", q: "sad songs", from: "#3b82f6", to: "#0b1a3d" },
  { name: "House", q: "house music", from: "#14b8a6", to: "#042f2e" },
  { name: "Rock", q: "rock", from: "#eab308", to: "#422006" },
  { name: "Workout", q: "workout", from: "#f43f5e", to: "#4c0519" },
];

interface TopArtist {
  id: string;
  name: string;
  cover: string | null;
  seed: Track;
  plays: number;
}

/** The artists you play most, from your history (streamed songs only, they have artist pages). */
function useTopArtists(n: number): TopArtist[] {
  const counts = useLibrary((s) => s.counts);
  const remote = useLibrary((s) => s.remote);
  return useMemo(() => {
    const by = new Map<string, TopArtist>();
    for (const [id, c] of Object.entries(counts)) {
      const t = remote[id];
      if (!t?.artistId || (t.kind !== "youtube" && t.kind !== "soundcloud")) continue;
      const a = by.get(t.artistId);
      const name = t.artist.split(/\s*,\s*/)[0];
      if (!a) by.set(t.artistId, { id: t.artistId, name, cover: t.cover, seed: t, plays: c });
      else {
        a.plays += c;
        if (c > (counts[a.seed.id] ?? 0)) a.seed = t;
      }
    }
    return [...by.values()].sort((a, b) => b.plays - a.plays).slice(0, n);
  }, [counts, remote, n]);
}

export function Discover() {
  const top = useTopArtists(6);
  const [genre, setGenre] = useState<(typeof GENRES)[number] | null>(null);
  const trending = useAudius("discover:trending", () => audius.trending("week"));
  const curId = usePlayer((s) => s.current()?.id);

  return (
    <div className="h-full overflow-y-auto px-12 pb-12 pt-4">
      <h1 className="text-[44px] font-bold leading-none tracking-[-0.04em]">Discover</h1>
      <p className="mt-2 text-[15px] text-white/50">New music picked from what you listen to.</p>

      {top.length > 0 && (
        <section className="mt-10">
          <Heading>Made for you</Heading>
          <div className="grid grid-cols-3 gap-4">
            {top.slice(0, 3).map((a, i) => (
              <MixCard key={a.id} a={a} big={i === 0} />
            ))}
          </div>
          {top.length > 3 && (
            <div className="mt-4 grid grid-cols-3 gap-4">
              {top.slice(3, 6).map((a) => (
                <MixCard key={a.id} a={a} />
              ))}
            </div>
          )}
        </section>
      )}

      <section className="mt-12">
        <Heading>Moods & genres</Heading>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
          {GENRES.map((g) => (
            <motion.button
              key={g.name}
              whileHover={{ y: -3 }}
              onClick={() => setGenre(genre?.name === g.name ? null : g)}
              className={clsx("relative h-28 overflow-hidden rounded-2xl p-4 text-left transition", genre?.name === g.name ? "ring-2 ring-white" : "ring-1 ring-white/[0.06]")}
              style={{ background: `linear-gradient(135deg, ${g.from}, ${g.to})` }}
            >
              <span className="relative text-[22px] font-bold tracking-[-0.02em] drop-shadow">{g.name}</span>
              <span className="absolute -bottom-6 -right-6 size-24 rounded-full bg-white/10 blur-xl" />
            </motion.button>
          ))}
        </div>
        {genre && <GenreView g={genre} onClose={() => setGenre(null)} />}
      </section>

      {top.length > 0 && <NewReleases artists={top} />}

      {trending.data && trending.data.length > 0 && (
        <div className="mt-12">
          <Shelf title="Trending this week">
            {trending.data.slice(0, 20).map((t, i) => (
              <MediaCard key={t.id} cover={t.cover} seed={t.title} title={t.title} sub={t.artist} active={t.id === curId} onOpen={() => playTracks(trending.data!, i)} onPlay={() => playTracks(trending.data!, i)} />
            ))}
          </Shelf>
        </div>
      )}

      {!top.length && (
        <p className="mt-12 text-sm text-white/40">Play some music and this page fills up with mixes and new releases from the artists you listen to.</p>
      )}
    </div>
  );
}

/** A big mix card: the artist's artwork, soft, with "Mix" and their name. Plays their radio. */
function MixCard({ a, big }: { a: TopArtist; big?: boolean }) {
  const [loading, setLoading] = useState(false);
  const start = async () => {
    setLoading(true);
    const radio = await sources.radio(a.seed.id).catch(() => []);
    setLoading(false);
    playTracks([a.seed, ...radio], 0, { shuffle: false });
  };
  return (
    <button onClick={start} className={clsx("group relative overflow-hidden rounded-3xl text-left ring-1 ring-white/[0.08] transition hover:ring-white/25", big ? "h-56" : "h-44")}>
      <Cover src={hiRes(a.cover)} seed={a.name} className="absolute inset-0 size-full scale-125 opacity-70 blur-2xl saturate-150" rounded="" mark={false} />
      <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/30 to-transparent" />
      <Cover src={hiRes(a.cover)} seed={a.name} className={clsx("absolute right-5 top-1/2 -translate-y-1/2 shadow-2xl shadow-black/60 transition duration-500 group-hover:scale-105", big ? "size-40" : "size-28")} rounded="rounded-2xl" mark={false} />
      <div className="absolute bottom-5 left-5 right-48">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/60">Mix</p>
        <p className={clsx("title-clamp mt-1 line-clamp-2 font-bold tracking-[-0.03em]", big ? "text-[32px]" : "text-2xl")}>{a.name}</p>
        <p className="mt-1.5 text-xs text-white/55">and songs like theirs</p>
      </div>
      <span className="absolute left-5 top-5 grid size-11 place-items-center rounded-full bg-white text-black opacity-0 shadow-xl transition group-hover:opacity-100">
        {loading ? <Loader2 className="size-4 animate-spin" /> : <Play className="ml-0.5 size-4 fill-black" />}
      </span>
    </button>
  );
}

/** Playlists, albums and songs for one mood / genre. */
function GenreView({ g, onClose }: { g: (typeof GENRES)[number]; onClose(): void }) {
  const res = useQuery(sourcesAvailable() ? `genre:${g.q}` : null, () => sources.search(g.q));
  const tracks = useMemo(() => (res.data?.tracks ?? []).map(toTrack).slice(0, 8), [res.data]);
  const lists = [...(res.data?.playlists ?? []), ...(res.data?.albums ?? [])];
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-6 rounded-3xl p-6 ring-1 ring-white/[0.08]" style={{ background: `linear-gradient(180deg, ${g.from}26, transparent 70%)` }}>
      <div className="mb-5 flex items-center justify-between">
        <h3 className="text-3xl font-bold tracking-[-0.03em]">{g.name}</h3>
        <button onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-xl text-white/60 hover:bg-white/[0.08] hover:text-white">
          <X className="size-5" />
        </button>
      </div>
      {res.loading && <Loader2 className="size-6 animate-spin text-white/40" />}
      {lists.length > 0 && (
        <Shelf title="Playlists & albums">
          {lists.map((l) => (
            <MediaCard key={l.id} cover={l.cover} seed={l.title} title={l.title} sub={l.type === "album" ? "Album" : "Playlist"} onOpen={() => openRef(refOf(l))} onHover={() => warmRef(l)} onPlay={() => playRef(refOf(l))} />
          ))}
        </Shelf>
      )}
      {tracks.length > 0 && (
        <div className="grid grid-cols-2 gap-x-6 gap-y-1">
          {tracks.map((t) => (
            <TrackTile key={t.id} t={t} list={[t]} i={0} />
          ))}
        </div>
      )}
    </motion.div>
  );
}

/** The latest albums and singles of the artists you play most. */
function NewReleases({ artists }: { artists: TopArtist[] }) {
  const ids = artists.slice(0, 5).map((a) => a.id);
  const q = useQuery(sourcesAvailable() ? `new:${ids.join(",")}` : null, async () => {
    const pages = await Promise.all(ids.map((id) => sources.page(id).catch(() => null)));
    return pages
      .flatMap((p) => (p ? [...p.singles, ...p.albums].map((r) => ({ ...r, artist: p.title })) : []))
      .sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
      .slice(0, 20);
  });
  if (!q.data?.length) return null;
  return (
    <div className="mt-12">
      <Shelf title="New from your artists">
        {q.data.map((r) => (
          <MediaCard key={r.id} cover={r.cover} seed={r.title} title={r.title} sub={[r.artist, r.year].filter(Boolean).join(" · ")} onHover={() => warmRef(r)} onOpen={() => openRef({ ...refOf(r), sub: r.artist })} onPlay={() => playRef(refOf(r))} />
        ))}
      </Shelf>
    </div>
  );
}

