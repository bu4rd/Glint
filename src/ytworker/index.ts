import { resolveTvAudio } from "./tv-playback";

declare global {
  interface Window {
    __glintWorker?: { tvAudio(videoId: string, authorization: string): Promise<Uint8Array> };
  }
}

window.__glintWorker = { tvAudio: resolveTvAudio };
