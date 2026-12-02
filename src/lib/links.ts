import { playSong, seek, usePlayer } from "./player";
import { toTrack } from "./sources";

export function initLinks() {
  window.glint?.onOpen(async ({ id, position }) => {
    const remote = await window.glint?.sources?.track(id).catch(() => null);
    if (!remote) {
      usePlayer.setState({ notice: "Couldn't open that song." });
      return;
    }
    playSong(toTrack(remote));
    if (position > 1) {

      const want = position;
      const off = usePlayer.subscribe((s) => {
        if (s.current()?.id !== id) return off();
        if (s.duration > 0) {
          off();
          seek(Math.min(want, s.duration - 2));
        }
      });
    }
  });
}
