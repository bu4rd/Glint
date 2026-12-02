import { usePlayer, toggle, next, prev } from "./player";
import { useLibrary } from "./library";

/**
 * Windows taskbar integration: Save / Previous / Play-Pause / Next buttons in the thumbnail
 * preview (like Spotify), and the window title shows the current song on hover.
 */

const ICONS: Record<string, { d: string; fill: boolean }> = {
  play: { d: "M7 4.5 L19.5 12 L7 19.5 Z", fill: true },
  pause: { d: "M6 4.5h4v15H6z M14 4.5h4v15h-4z", fill: true },
  prev: { d: "M18.5 5 L8.5 12 L18.5 19 Z M5 5h2.5v14H5z", fill: true },
  next: { d: "M5.5 5 L15.5 12 L5.5 19 Z M16.5 5H19v14h-2.5z", fill: true },
  heart: { d: "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z", fill: false },
  hearted: { d: "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z", fill: true },
};

function draw(d: string, fill: boolean) {
  const c = document.createElement("canvas");
  c.width = c.height = 32; // 16px at 200% scale
  const g = c.getContext("2d")!;
  g.scale(32 / 24, 32 / 24);
  g.fillStyle = g.strokeStyle = "#ffffff";
  g.lineWidth = 2;
  g.lineJoin = g.lineCap = "round";
  const p = new Path2D(d);
  if (fill) g.fill(p);
  else g.stroke(p);
  return c.toDataURL("image/png");
}

export function initTaskbar() {
  const bridge = window.glint;
  if (bridge) {
    bridge.setThumbarIcons(Object.fromEntries(Object.entries(ICONS).map(([k, v]) => [k, draw(v.d, v.fill)])));
    bridge.onThumbarAction((a) => {
      const t = usePlayer.getState().current();
      if (a === "toggle") toggle();
      else if (a === "next") next();
      else if (a === "prev") prev();
      else if (a === "like" && t && t.kind !== "radio") useLibrary.getState().toggleLike(t);
    });
  }

  let last = "";
  const sync = () => {
    const p = usePlayer.getState();
    const t = p.current();
    const state = {
      hasTrack: !!t,
      playing: p.playing,
      canLike: !!t && t.kind !== "radio",
      liked: !!t && useLibrary.getState().liked.includes(t.id),
    };
    const key = JSON.stringify(state);
    if (key !== last) {
      last = key;
      bridge?.setThumbarState(state);
    }
    const title = t ? `${t.title} • ${t.artist}` : "Glint";
    if (document.title !== title) document.title = title;
  };
  usePlayer.subscribe(sync);
  useLibrary.subscribe(sync);
  sync();
}
