/**
 * Glint's YouTube worker: runs inside a hidden page on youtube.com (with the TV user agent), where
 * YouTube's TV checks and streaming work. Glint calls `window.__glintWorker.tvAudio(id, auth)` and
 * gets the whole song back. Built on its own into dist-worker/ytworker.js (see vite.worker.config.ts).
 */
import { resolveTvAudio } from "./tv-playback";

declare global {
  interface Window {
    __glintWorker?: { tvAudio(videoId: string, authorization: string): Promise<Uint8Array> };
  }
}

window.__glintWorker = { tvAudio: resolveTvAudio };
