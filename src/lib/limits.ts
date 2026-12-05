import { create } from "zustand";

export const LIMITS = {
  playlists: 50,
  liked: 1000,
  playlistTracks: 5000,
  saved: 500,
  uploadsPerHour: 30,
  avatarBytes: 8 * 1024 * 1024,
};

export const useLimitNote = create<{ note: { key: number; text: string } | null }>(() => ({ note: null }));
let timer = 0;

export function limitReached(text: string) {
  clearTimeout(timer);
  useLimitNote.setState({ note: { key: Date.now(), text } });
  timer = window.setTimeout(() => useLimitNote.setState({ note: null }), 3500);
}

const UPLOADS = "glint-uploads";
const HOUR = 3600_000;

export function takeUpload(): boolean {
  let stamps: number[] = [];
  try {
    stamps = JSON.parse(localStorage.getItem(UPLOADS) ?? "[]");
  } catch {}
  const recent = stamps.filter((t) => Date.now() - t < HOUR);
  if (recent.length >= LIMITS.uploadsPerHour) {
    limitReached(`You can upload ${LIMITS.uploadsPerHour} images per hour. Try again a bit later.`);
    return false;
  }
  localStorage.setItem(UPLOADS, JSON.stringify([...recent, Date.now()]));
  return true;
}
