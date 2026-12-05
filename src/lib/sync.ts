import { report, useAccount } from "./account";
import { useLibrary } from "./library";
import { usePlayer, usePlayhead } from "./player";
import type { Track } from "./types";

const MIN_PLAY = 30;
const https = (u: string | null | undefined) => (u && u.startsWith("https://") ? u : null);

let heard = { id: "", secs: 0, last: 0, sent: false };

function sendPlay(t: Track, secs: number) {
  void report("/me/plays", "POST", { id: t.id, title: t.title, artist: t.artist, cover: https(t.cover), seconds: Math.round(secs) });
}

function sendNow() {
  const { playing, duration } = usePlayer.getState();
  const t = usePlayer.getState().current();
  void report(
    "/me/now",
    "PUT",
    t ? { title: t.title, artist: t.artist, cover: https(t.cover), duration: duration || t.duration, position: usePlayhead.getState().time, paused: !playing } : {},
  );
}

function sendPlaylists() {
  const { playlists, tracks, remote } = useLibrary.getState();
  const index = new Map([...Object.values(remote), ...tracks].map((t) => [t.id, t]));
  void report(
    "/me/playlists",
    "PUT",
    playlists.slice(0, 12).map((p) => ({
      name: p.name,
      count: p.trackIds.length,
      cover: https(p.cover) ?? https(p.trackIds.map((id) => index.get(id)?.cover).find((c) => https(c))),
    })),
  );
}

function track(time: number) {
  const t = usePlayer.getState().current();
  if (!t || t.kind === "radio") return;
  if (heard.id !== t.id) heard = { id: t.id, secs: 0, last: time, sent: false };
  const step = time - heard.last;
  heard.last = time;
  if (step > 0 && step < 2 && usePlayer.getState().playing) heard.secs += step;
  if (!heard.sent && heard.secs >= Math.min(MIN_PLAY, (t.duration || MIN_PLAY) / 2)) {
    heard.sent = true;
    sendPlay(t, heard.secs);
  }
}

let nowTimer = 0;
const nowSoon = () => {
  clearTimeout(nowTimer);
  nowTimer = window.setTimeout(sendNow, 800);
};

let listTimer = 0;
const listsSoon = () => {
  clearTimeout(listTimer);
  listTimer = window.setTimeout(sendPlaylists, 5000);
};

export function initSync() {
  usePlayhead.subscribe((s) => track(s.time));
  usePlayer.subscribe((s, prev) => {
    if (s.current()?.id !== prev.current()?.id || s.playing !== prev.playing) nowSoon();
  });
  usePlayhead.subscribe((s, prev) => Math.abs(s.time - prev.time) > 3 && nowSoon());
  useLibrary.subscribe((s, prev) => s.playlists !== prev.playlists && listsSoon());
  useAccount.subscribe((s, prev) => {
    if (!s.token || s.token === prev.token) return;
    sendPlaylists();
    sendNow();
  });
  window.setInterval(() => usePlayer.getState().playing && sendNow(), 60_000);
  window.addEventListener("beforeunload", () => report("/me/now", "PUT", {}));
  if (useAccount.getState().token) listsSoon();
}
