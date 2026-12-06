import { create } from "zustand";
import { pause, usePlayer } from "../lib/player";

export const useSleep = create<{ until: number | null; endOfTrack: boolean }>(() => ({ until: null, endOfTrack: false }));

let timer = 0;

export function cancelSleep() {
  window.clearTimeout(timer);
  useSleep.setState({ until: null, endOfTrack: false });
}

export function sleepIn(minutes: number) {
  cancelSleep();
  const until = Date.now() + minutes * 60_000;
  useSleep.setState({ until });
  timer = window.setTimeout(() => {
    pause();
    cancelSleep();
  }, until - Date.now());
}

export function sleepAtEnd() {
  cancelSleep();
  useSleep.setState({ endOfTrack: true });
}

usePlayer.subscribe((s, prev) => {
  if (s.index !== prev.index && useSleep.getState().endOfTrack) {
    pause();
    cancelSleep();
  }
});
