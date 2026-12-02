import { playSong, seek, usePlayer } from "./player";
import { toTrack } from "./sources";

/**
 * Songs opened from outside: "Play on Glint" (the song from the start) and "Listen along" (the
 * song where your friend is right now) on someone's Discord status.
 */
export function initLinks() {
  window.glint?.onOpen(async ({ id, position }) => {
    const remote = await window.glint?.sources?.track(id).catch(() => null);
    if (!remote) {
      usePlayer.setState({ notice: "Couldn't open that song." });
      return;
    }
    playSong(toTrack(remote));
    if (position > 1) {
      // jump to the friend's position once the audio is ready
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
