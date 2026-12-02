import { useEffect, useMemo, useState } from "react";
import { Heading, MediaCard, Shelf, TrackTile } from "./Shelf";
import { useLibrary, useTrackIndex } from "../lib/library";
import { playTracks, usePlayer } from "../lib/player";
import { isStreamed, sources, sourcesAvailable, toTrack, useQuery } from "../lib/sources";
import { openRef, playRef, warmRef } from "../lib/collections";
import { recentSearches } from "../lib/searches";
import { go } from "../lib/settings";
import { useFrozenWhileHidden } from "../lib/visible";
import type { Track } from "../lib/types";

const artistKey = (t: Track) => (t.artistId ?? t.artist).toLowerCase();

/** Interleave lists, drop repeats and songs in `skip`, at most two songs per artist. */
function blend(lists: Track[][], skip: Set<string>, n: number, perArtist = 2): Track[] {
  const out: Track[] = [];
  const per = new Map<string, number>();
  for (let i = 0; out.length < n && lists.some((l) => i < l.length); i++)
    for (const l of lists) {
      const t = l[i];
      if (!t || skip.has(t.id) || out.length >= n) continue;
      const k = artistKey(t);
      if ((per.get(k) ?? 0) >= perArtist) continue;
      per.set(k, (per.get(k) ?? 0) + 1);
      skip.add(t.id);
      out.push(t);
    }
  return out;
}


/**
 * Below the Home hero: songs to discover, all from the catalog (YouTube Music / SoundCloud) and
 * picked from what you play and search for.
 */
export function HomeMore() {
  // minimized: nothing here follows the player or fetches new rows
  const history = useFrozenWhileHidden(useLibrary((s) => s.history));
  const recent = useFrozenWhileHidden(useLibrary((s) => s.recent));
  const counts = useFrozenWhileHidden(useLibrary((s) => s.counts));
  const remote = useLibrary((s) => s.remote);
  const byId = useTrackIndex();
  const curId = usePlayer((s) => s.current()?.id);
  const online = sourcesAvailable();

  const [searches, setSearches] = useState(recentSearches);
  useEffect(() => {
    const on = () => setSearches(recentSearches());
    window.addEventListener("glint-searches", on);
    return () => window.removeEventListener("glint-searches", on);
  }, []);

  const played = useMemo(() => history.map((h) => byId.get(h.id)).filter((t): t is Track => !!t && t.kind !== "radio"), [history, byId]);
  const heard = useMemo(() => new Set(history.slice(0, 120).map((h) => h.id)), [history]);

  // the last few different artists you played seed the picks
  const seeds = useMemo(() => {
    const seen = new Set<string>();
    return played.filter((t) => isStreamed(t) && !seen.has(artistKey(t)) && !!seen.add(artistKey(t))).slice(0, 4);
  }, [played]);
  const radios = useQuery(online && seeds.length ? `home:radios:${seeds.map((s) => s.id).join(",")}` : null, () =>
    Promise.all(seeds.map((s) => sources.radio(s.id).catch(() => [] as Track[]))),
  );

  // what you searched for: the songs those searches find
  const queries = searches.slice(0, 3);
  const searched = useQuery(online && queries.length ? `home:searches:${queries.join("|")}` : null, () =>
    Promise.all(queries.map((q) => sources.search(q).then((r) => r.tracks.map(toTrack)).catch(() => [] as Track[]))),
  );

  const topArtists = useMemo(() => {
    const by = new Map<string, { id: string; name: string; cover: string | null; source: "youtube" | "soundcloud"; plays: number }>();
    for (const [id, c] of Object.entries(counts)) {
      const t = remote[id];
      if (!t?.artistId || (t.kind !== "youtube" && t.kind !== "soundcloud")) continue;
      const a = by.get(t.artistId);
      if (a) a.plays += c;
      else by.set(t.artistId, { id: t.artistId, name: t.artist.split(/\s*,\s*/)[0], cover: t.cover, source: t.kind, plays: c });
    }
    return [...by.values()].sort((a, b) => b.plays - a.plays).slice(0, 12);
  }, [counts, remote]);

  // the most played artist's songs you haven't heard yet
  const top = topArtists[0];
  const topPage = useQuery(online && top ? `page:${top.id}` : null, () => sources.page(top!.id));

  const rows = useMemo(() => {
    const skip = new Set(heard);
    const lists = radios.data ?? [];
    const picks = blend(lists.slice(1).length ? lists.slice(1) : lists, skip, 12);
    const because = blend(lists.slice(0, 1), skip, 14);
    const fromSearch = blend(searched.data ?? [], skip, 14);
    const byTop = blend([(topPage.data?.tracks ?? []).map(toTrack)], skip, 14, 99);
    return { picks, because, fromSearch, byTop };
  }, [radios.data, searched.data, topPage.data, heard]);

  const songCards = (list: Track[]) =>
    list.map((t, i) => (
      <MediaCard key={t.id} cover={t.cover} seed={t.album || t.title} title={t.title} sub={t.artist} explicit={t.explicit} active={curId === t.id} onOpen={() => playTracks(list, i)} onPlay={() => playTracks(list, i)} onHover={() => sources.warm(t.id)} />
    ));

  return (
    <div className="relative px-12 pb-16 pt-4">
      {(rows.picks.length > 0 || radios.loading) && (
        <section className="mb-12">
          <Heading accent="for you">Picked</Heading>
          <div className="grid grid-cols-3 gap-x-4 gap-y-1">
            {rows.picks.length
              ? rows.picks.map((t, i) => <TrackTile key={t.id} t={t} list={rows.picks} i={i} />)
              : Array.from({ length: 9 }, (_, k) => <div key={k} className="h-16 rounded-xl bg-white/[0.04]" />)}
          </div>
        </section>
      )}

      {rows.because.length > 0 && seeds[0] && (
          <Shelf title="Because you played" accent={seeds[0].title}>{songCards(rows.because)}</Shelf>
      )}

      {rows.fromSearch.length > 0 && (
          <Shelf title="From your" accent="searches">{songCards(rows.fromSearch)}</Shelf>
      )}

      {rows.byTop.length > 0 && top && (
          <Shelf title="More by" accent={top.name}>{songCards(rows.byTop)}</Shelf>
      )}

      {recent.length > 0 && (
          <Shelf title="Jump back" accent="in">
            {recent.slice(0, 14).map((r) => (
              <MediaCard key={r.id} cover={r.cover} seed={r.title} title={r.title} sub={r.sub} round={r.type === "artist"} onOpen={() => openRef(r)} onPlay={() => void playRef(r)} onHover={() => warmRef(r)} />
            ))}
          </Shelf>
      )}

      {topArtists.length > 2 && (
          <Shelf title="Your top" accent="artists">
            {topArtists.map((a) => {
              const ref = { id: a.id, source: a.source, type: "artist" as const, title: a.name, sub: "Artist", cover: a.cover };
              return <MediaCard key={a.id} cover={a.cover} seed={a.name} title={a.name} sub={`${a.plays} plays`} round onOpen={() => go({ page: "item", id: a.id, ref })} onHover={() => warmRef(ref)} />;
            })}
          </Shelf>
      )}

      {played.length > 1 && (
          <Shelf title="Recently" accent="played" action={<button onClick={() => go({ page: "recent" })} className="text-sm font-semibold text-white/60 hover:text-white">Show all</button>}>
            {played.slice(0, 16).map((t, i) => (
              <MediaCard key={t.id} cover={t.cover} seed={t.album || t.title} title={t.title} sub={t.artist} explicit={t.explicit} active={curId === t.id} onOpen={() => playTracks(played.slice(0, 50), i)} onPlay={() => playTracks(played.slice(0, 50), i)} />
            ))}
          </Shelf>
      )}
    </div>
  );
}
