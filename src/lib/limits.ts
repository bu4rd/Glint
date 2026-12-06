import { create } from "zustand";
import { useAccount } from "./account";

const FREE = {
  playlists: 50,
  liked: 1000,
  playlistTracks: 5000,
  saved: 500,
  uploadsPerHour: 30,
  avatarBytes: 8 * 1024 * 1024,
};

const PREMIUM: typeof FREE = {
  playlists: 100,
  liked: 5000,
  playlistTracks: 10000,
  saved: 1000,
  uploadsPerHour: 60,
  avatarBytes: 16 * 1024 * 1024,
};

export const limits = () => (useAccount.getState().me?.badges.includes("premium") ? PREMIUM : FREE);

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
  if (recent.length >= limits().uploadsPerHour) {
    limitReached(`You can upload ${limits().uploadsPerHour} images per hour. Try again a bit later.`);
    return false;
  }
  localStorage.setItem(UPLOADS, JSON.stringify([...recent, Date.now()]));
  return true;
}
