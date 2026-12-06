import type { Track } from "./types";

const CONTROL = /[\p{Cc}\p{Cf}]/gu;
const TAGS = /<\/?[a-z!][^>]*>/gi;
const KINDS = new Set<Track["kind"]>(["local", "radio", "audius", "youtube", "soundcloud", "glint"]);
const MEDIA = /^(https:|http:|blob:|asset:|glint-media:)/i;
const IMAGE = /^(https:|http:|blob:|asset:|glint-media:|data:image\/(png|jpe?g|webp|gif|avif);base64,)/i;

export function safeText(v: unknown, max = 200): string {
  return typeof v === "string" ? v.replace(TAGS, "").replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function safeImage(v: unknown): string | null {
  return typeof v === "string" && v.length < 2_000_000 && IMAGE.test(v.trim()) ? v.trim() : null;
}

const safeNumber = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null);

export function safeTrack(t: Track): Track | null {
  const id = safeText(t?.id, 300);
  if (!id || !KINDS.has(t.kind) || typeof t.src !== "string" || !MEDIA.test(t.src)) return null;
  const artist = safeText(t.artist) || "Unknown artist";
  return {
    ...t,
    id,
    title: safeText(t.title) || "Untitled",
    artist,
    album: safeText(t.album),
    albumArtist: safeText(t.albumArtist) || artist,
    duration: safeNumber(t.duration, 86_400) ?? 0,
    trackNo: safeNumber(t.trackNo, 10_000),
    year: safeNumber(t.year, 3000),
    genre: safeText(t.genre, 60) || null,
    cover: safeImage(t.cover),
    artistId: safeText(t.artistId, 200) || undefined,
    albumId: safeText(t.albumId, 200) || undefined,
    artists: Array.isArray(t.artists)
      ? t.artists
          .slice(0, 20)
          .map((a) => ({ id: safeText(a?.id, 200) || null, name: safeText(a?.name) }))
          .filter((a) => a.name)
      : undefined,
    permalink: t.permalink && /^https:\/\//i.test(t.permalink) ? t.permalink.slice(0, 500) : undefined,
    explicit: t.explicit === true || undefined,
  };
}

export const safeTracks = (list: Track[]) => list.map(safeTrack).filter((t): t is Track => !!t);
