import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { CollectionRef } from "./library";

export type Page = "home" | "search" | "library" | "liked" | "recent" | "local" | "discover" | "radio" | "settings";

export type Route =
  | { page: Page }
  /** a YouTube Music / SoundCloud artist, album or playlist; `ref` shows the header while it loads */
  | { page: "item"; id: string; ref?: Omit<CollectionRef, "at"> }
  /** one of your playlists, or an album from your files */
  | { page: "playlist"; id: string }
  | { page: "album"; id: string };

interface Settings {
  route: Route;
  back: Route[];
  forward: Route[];
  onlineLyrics: boolean;
  view: "grid" | "list";
  searchSource: "all" | "youtube" | "soundcloud";
  /** Playback */
  doubleClick: "play" | "queue";
  startEmpty: boolean;
  /** "Welcome back" when Glint opens, with a song picked from your recent listening */
  welcome: boolean;
  /** start Glint when the PC starts (installed app only) */
  openAtLogin: boolean;
  /** audio output device id ("" = system default) */
  outputDevice: string;
  pauseOnDeviceChange: boolean;
  /** Shortcuts: how much ↑ / ↓ change the volume */
  volumeStep: number;
  /** Profile: shown on your playlists */
  profileName: string;
  profileAvatar: string | null;
  set(patch: Partial<Pick<Settings, "doubleClick" | "startEmpty" | "welcome" | "openAtLogin" | "outputDevice" | "pauseOnDeviceChange" | "volumeStep" | "profileName" | "profileAvatar">>): void;
  go(r: Route): void;
  /** kept for older callers: go to a top-level page */
  setPage(p: Page): void;
  goBack(): void;
  goForward(): void;
  setView(v: "grid" | "list"): void;
  setOnlineLyrics(v: boolean): void;
  setSearchSource(v: Settings["searchSource"]): void;
}

const same = (a: Route, b: Route) => a.page === b.page && ("id" in a ? a.id : "") === ("id" in b ? b.id : "");

export const useSettings = create<Settings>()(
  persist(
    (set, get) => ({
      route: { page: "home" },
      back: [],
      forward: [],
      onlineLyrics: true,
      view: "grid",
      searchSource: "all",
      doubleClick: "play",
      startEmpty: false,
      welcome: true,
      openAtLogin: true,
      outputDevice: "",
      pauseOnDeviceChange: true,
      volumeStep: 0.05,
      profileName: "",
      profileAvatar: null,
      set: (patch) => set(patch),
      go: (route) => {
        const cur = get().route;
        if (same(cur, route)) return;
        set({ route, back: [...get().back, cur].slice(-50), forward: [] });
      },
      setPage: (page) => get().go({ page }),
      goBack: () => {
        const { back, route, forward } = get();
        const prev = back[back.length - 1];
        if (prev) set({ route: prev, back: back.slice(0, -1), forward: [route, ...forward] });
      },
      goForward: () => {
        const { back, route, forward } = get();
        const nxt = forward[0];
        if (nxt) set({ route: nxt, back: [...back, route], forward: forward.slice(1) });
      },
      setView: (view) => set({ view }),
      setOnlineLyrics: (onlineLyrics) => set({ onlineLyrics }),
      setSearchSource: (searchSource) => set({ searchSource }),
    }),
    { name: "glint-settings", partialize: (s) => ({
        onlineLyrics: s.onlineLyrics, view: s.view, searchSource: s.searchSource, doubleClick: s.doubleClick, startEmpty: s.startEmpty, welcome: s.welcome, openAtLogin: s.openAtLogin,
        outputDevice: s.outputDevice, pauseOnDeviceChange: s.pauseOnDeviceChange, volumeStep: s.volumeStep, profileName: s.profileName, profileAvatar: s.profileAvatar,
      }) },
  ),
);

export const go = (r: Route) => useSettings.getState().go(r);
