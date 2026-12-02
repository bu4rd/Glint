import { usePlayer } from "./player";

/** Shows what you're playing on Discord ("Listening to Glint"). On by default. */
export const discordOn = () => localStorage.getItem("glint-discord") !== "0";
export function setDiscordOn(on: boolean) {
  localStorage.setItem("glint-discord", on ? "1" : "0");
  window.glint?.discord?.setEnabled(on);
  if (on) sync(true);
}

let last = "";
let lastTime = 0;
function sync(force = false) {
  const bridge = window.glint?.discord;
  if (!bridge) return;
  const p = usePlayer.getState();
  const t = p.current();
  if (!t || t.kind === "radio" && !p.playing) {
    if (last !== "none" || force) bridge.setSong(null);
    last = "none";
    return;
  }
  // only when the song, play / pause or position (a seek) changes
  const key = `${t.id}|${p.playing}|${t.title}`;
  const jumped = Math.abs(p.time - lastTime) > 3;
  lastTime = p.time;
  if (key === last && !jumped && !force) return;
  last = key;
  const url = t.kind === "youtube" ? `https://music.youtube.com/watch?v=${t.id.slice(3)}` : t.kind === "audius" ? t.permalink : undefined;
  bridge.setSong({
    id: t.kind === "youtube" || t.kind === "soundcloud" ? t.id : undefined,
    title: t.title,
    artist: t.artist,
    album: t.album,
    cover: t.cover?.startsWith("https://") ? t.cover : null,
    duration: t.kind === "radio" ? 0 : p.duration || t.duration,
    position: p.time,
    playing: p.playing,
    url,
  });
}

export function initDiscord() {
  window.glint?.discord?.setEnabled(discordOn());
  usePlayer.subscribe(() => sync());
  sync(true);
}
