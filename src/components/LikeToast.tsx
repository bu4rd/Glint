import { AnimatePresence, motion } from "framer-motion";
import { Heart } from "lucide-react";
import { useEffect } from "react";
import { create } from "zustand";
import { Cover } from "./Cover";
import { useLibrary } from "../lib/library";
import type { Track } from "../lib/types";

interface LikeNote {
  key: number;
  track: Track;
  added: boolean;
}

const useNote = create<{ note: LikeNote | null }>(() => ({ note: null }));
let timer = 0;

/** Show "Added to / Removed from Liked songs" for a moment. */
export function notifyLike(track: Track, added: boolean) {
  clearTimeout(timer);
  useNote.setState({ note: { key: Date.now(), track, added } });
  hide(4500);
}
function hide(ms: number) {
  clearTimeout(timer);
  timer = window.setTimeout(() => useNote.setState({ note: null }), ms);
}

// every like / unlike anywhere in the app (rows, player bar, taskbar, now playing) shows it
useLibrary.subscribe((s, prev) => {
  if (s.liked === prev.liked) return;
  const added = s.liked.find((id) => !prev.liked.includes(id));
  const removed = prev.liked.find((id) => !s.liked.includes(id));
  const id = added ?? removed;
  const t = id ? (s.remote[id] ?? s.tracks.find((x) => x.id === id)) : undefined;
  if (t) notifyLike(t, !!added);
});

/** Little hearts and dots that burst out of the heart when you like a song. */
function Splash() {
  const bits = Array.from({ length: 10 }, (_, i) => (i / 10) * Math.PI * 2);
  return (
    <span className="pointer-events-none absolute inset-0">
      <motion.span
        className="absolute inset-0 rounded-full ring-2 ring-white/70"
        initial={{ scale: 0.4, opacity: 0.9 }}
        animate={{ scale: 2.2, opacity: 0 }}
        transition={{ duration: 0.6, ease: "easeOut" }}
      />
      {bits.map((a, i) => (
        <motion.span
          key={i}
          className="absolute left-1/2 top-1/2 -ml-[3px] -mt-[3px] size-1.5 rounded-full bg-white"
          initial={{ x: 0, y: 0, scale: 1, opacity: 1 }}
          animate={{ x: Math.cos(a) * (i % 2 ? 26 : 20), y: Math.sin(a) * (i % 2 ? 26 : 20), scale: 0, opacity: 0 }}
          transition={{ duration: 0.55, ease: "easeOut", delay: 0.05 }}
        />
      ))}
    </span>
  );
}

export function LikeToast() {
  const note = useNote((s) => s.note);
  const toggleLike = useLibrary((s) => s.toggleLike);
  useEffect(() => () => clearTimeout(timer), []);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-28 z-50 flex justify-center">
      <AnimatePresence mode="popLayout">
        {note && (
          <motion.div
            key={note.key}
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ type: "spring", bounce: 0.3, duration: 0.45 }}
            onMouseEnter={() => clearTimeout(timer)}
            onMouseLeave={() => hide(2000)}
            className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-white/10 bg-[#161618]/90 py-2 pl-2 pr-4 shadow-2xl shadow-black/60 backdrop-blur-xl"
          >
            <span className="relative">
              <Cover src={note.track.cover} seed={note.track.album || note.track.title} className="size-10" rounded="rounded-lg" mark={false} />
              <motion.span
                className="absolute -bottom-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-white text-black shadow-lg"
                initial={note.added ? { scale: 0 } : false}
                animate={{ scale: [0, 1.35, 1] }}
                transition={{ duration: 0.45, times: [0, 0.6, 1] }}
              >
                <Heart className={note.added ? "size-3.5 fill-black" : "size-3.5"} />
                {note.added && <Splash />}
              </motion.span>
            </span>
            <p className="text-sm">
              <span className="font-semibold">{note.added ? "Added to Liked songs." : "Removed from Liked songs."}</span>
            </p>
            <button onClick={() => toggleLike(note.track)} className="ml-2 text-sm font-semibold text-white/60 transition hover:text-white">
              Undo
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
