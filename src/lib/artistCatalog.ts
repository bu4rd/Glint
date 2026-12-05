import { ARTIST_API, artistRequest, json } from "./account";
import type { Track } from "./types";

export interface Artist {
  handle: string;
  name: string;
  bio: string;
  avatar: string | null;
}

export interface Application extends Omit<Artist, "avatar"> {
  id: string;
  proof: string;
  status: "pending" | "approved" | "rejected";
  reason: string | null;
}

export type ReleaseKind = "single" | "ep" | "album";

export interface Release {
  id: string;
  title: string;
  kind: ReleaseKind;
  cover: string | null;
  publishedAt: number;
  tracks: { id: string; title: string; number: number; duration: number; src: string }[];
}

interface Studio {
  application: Application | null;
  pending: Application[];
  releases: Release[];
  avatar: string | null;
}

export const RELEASE_LABELS: Record<ReleaseKind, string> = { single: "Single", ep: "EP", album: "Album" };

export const loadStudio = () => artistRequest<Studio>("/studio");
export const applyForArtist = (input: Pick<Application, "handle" | "name" | "bio" | "proof">) =>
  artistRequest<Application>("/applications", json("POST", input));
export const reviewApplication = (id: string, status: "approved" | "rejected", reason?: string) =>
  artistRequest<Application>(`/applications/${id}`, json("PATCH", { status, reason }));
export const saveArtist = (input: { name: string; bio: string; avatar?: string | null }) =>
  artistRequest<Artist>("/profile", json("PATCH", input));
export const publishRelease = (input: { title: string; kind: ReleaseKind; cover: string | null; tracks: { title: string; asset: string }[]; rights: boolean }) =>
  artistRequest<Release>("/releases", json("POST", input));

export const findArtists = (q: string) => artistRequest<Artist[]>(`/artists?q=${encodeURIComponent(q)}`, undefined, false);
export const loadArtist = (handle: string) =>
  artistRequest<{ artist: Artist; releases: Release[]; topTrackIds: string[] }>(`/artists/${encodeURIComponent(handle)}`, undefined, false);
export const loadProfileArtist = (accountHandle?: string) =>
  artistRequest<{ artist: Artist | null; releases: Release[] }>(
    accountHandle ? `/profile?handle=${encodeURIComponent(accountHandle)}` : "/profile",
    undefined,
    !accountHandle,
  );
export const loadRelease = (id: string) =>
  artistRequest<{ artist: Artist; release: Release }>(`/releases/${encodeURIComponent(id)}`, undefined, false);
export const reportArtistListen = (id: string, seconds: number) =>
  artistRequest(`/listens/${encodeURIComponent(id.replace(/^glint:/, ""))}`, json("POST", { seconds }));

const FILE_TYPES: Record<string, string> = {
  mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac", ogg: "audio/ogg", opus: "audio/opus",
  m4a: "audio/mp4", aac: "audio/aac", webm: "audio/webm",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
};

export async function uploadArtistFile(file: File, kind: "audio" | "image") {
  const type = FILE_TYPES[file.name.split(".").pop()?.toLowerCase() ?? ""];
  if (!type?.startsWith(kind + "/")) throw new Error(`Unsupported file type for ${file.name}.`);
  const limit = kind === "audio" ? 80 : 8;
  if (!file.size || file.size > limit * 1024 * 1024) throw new Error(`${file.name} must be between 1 byte and ${limit} MB.`);
  const { id } = await artistRequest<{ id: string }>(`/assets?kind=${kind}`, {
    method: "POST",
    headers: { "Content-Type": type },
    body: file,
  });
  return id;
}

export const artistMedia = (path: string | null) => path ? ARTIST_API + path : null;

export function releaseTracks(artist: Artist, release: Release): Track[] {
  return release.tracks.map((t) => ({
    id: `glint:${t.id}`,
    kind: "glint",
    title: t.title,
    artist: artist.name,
    artistId: artist.handle,
    album: release.title,
    albumId: release.id,
    albumArtist: artist.name,
    cover: artistMedia(release.cover ?? artist.avatar),
    src: ARTIST_API + t.src,
    duration: t.duration,
    trackNo: t.number,
    year: new Date(release.publishedAt).getFullYear(),
    genre: null,
    addedAt: release.publishedAt,
  }));
}
