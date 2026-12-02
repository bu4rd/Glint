import { useEffect, useState } from "react";
import type { Track } from "./types";
import { patchCurrent, usePlayer } from "./player";

export interface Station {
  id: string;
  title: string;
  description: string;
  genre: string;
  dj: string;
  image: string;
  listeners: number;
  lastPlaying: string;
}

let cache: Promise<Station[]> | null = null;

export function fetchStations(): Promise<Station[]> {
  cache ??= fetch("https://api.somafm.com/channels.json")
    .then((r) => r.json())
    .then((j: { channels: Record<string, string>[] }) =>
      j.channels
        .filter((c) => !/holiday|news|spoken/.test(c.genre) && c.id !== "scanner")
        .map((c) => ({
          id: c.id, title: c.title, description: c.description, genre: c.genre.split("|")[0], dj: c.dj,
          image: c.xlimage || c.largeimage || c.image, listeners: Number(c.listeners) || 0, lastPlaying: c.lastPlaying ?? "",
        }))
        .sort((a, b) => b.listeners - a.listeners),
    )
    .catch((e) => {
      cache = null;
      throw e;
    });
  return cache;
}

export function useStations() {
  const [stations, setStations] = useState<Station[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    fetchStations().then(setStations, () => setError(true));
  }, []);
  return { stations, error };
}

export function stationTrack(s: Station): Track {
  return {
    id: `radio-${s.id}`, kind: "radio", title: s.title, artist: `${s.genre} radio`, album: s.title, albumArtist: "SomaFM",
    duration: 0, trackNo: null, year: null, genre: s.genre, cover: s.image, src: `https://ice1.somafm.com/${s.id}-128-mp3`, addedAt: 0,
  };
}

export interface Song { title: string; artist: string; album: string; date: number }

export async function fetchSongs(id: string): Promise<Song[]> {
  const r = await fetch(`https://api.somafm.com/songs/${id}.json`);
  const j = (await r.json()) as { songs: { title: string; artist: string; album: string; date: string }[] };
  return j.songs.map((s) => ({ ...s, date: Number(s.date) * 1000 }));
}

/** While a station plays, keep the player's title in sync with the song on air. */
export function useRadioNowPlaying() {
  const cur = usePlayer((s) => s.current());
  const stationId = cur?.kind === "radio" ? cur.id.slice(6) : null;
  useEffect(() => {
    if (!stationId) return;
    let alive = true;
    const station = cur!.album;
    const tick = () =>
      fetchSongs(stationId)
        .then((songs) => {
          const s = songs[0];
          if (alive && s) patchCurrent({ title: s.title, artist: `${s.artist} · ${station}` });
        })
        .catch(() => {});
    tick();
    const t = setInterval(tick, 20_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stationId]);
}
