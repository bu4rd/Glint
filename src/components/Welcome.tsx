import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { Cover } from "./Cover";
import { useLibrary } from "../lib/library";
import { useSettings } from "../lib/settings";
import { playTracks, usePlayer } from "../lib/player";
import { recommend } from "../lib/smart";
import { hiRes } from "../lib/sources";
import type { Track } from "../lib/types";
import { media } from "../lib/media";

/** Shown once each time Glint opens (a reload of the window doesn't count). */
const SEEN = "glint-welcomed";

/** Songs to start: something like what you played lately (not the same songs again). */
async function pickSongs(): Promise<Track[]> {
  const lib = useLibrary.getState();
  const index = new Map([...Object.values(lib.remote), ...lib.tracks].map((t) => [t.id, t]));
  const recent = lib.history.map((h) => index.get(h.id)).filter((t): t is Track => !!t && t.kind !== "radio").slice(0, 12);
  if (!recent.length) return [];
  const seed = recent[Math.floor(Math.random() * Math.min(4, recent.length))];
  const exclude = new Set(lib.history.slice(0, 40).map((h) => h.id));
  const timeout = new Promise<Track[]>((r) => setTimeout(() => r([]), 7000));
  const recs = await Promise.race([recommend(seed, exclude, 6).catch(() => []), timeout]);
  if (recs.length) return recs;
  // nothing new found (offline): one of your recent songs, not the very last one
  const older = recent.slice(1);
  return older.length ? [older[Math.floor(Math.random() * older.length)]] : [];
}

/**
 * "Welcome back": a few words that light up like lyrics, then the song Glint picked for you
 * starts. Click anywhere (or press a key) to skip.
 */
export function Welcome() {
  const enabled = useSettings((s) => s.welcome);
  const [open, setOpen] = useState(() => enabled && !sessionStorage.getItem(SEEN));
  const [song, setSong] = useState<Track | null>(null);
  const [lit, setLit] = useState(0);
  const returning = useLibrary((s) => s.history.length > 0);

  const lines = returning ? ["Welcome back", "Based on your recent playback,", "I started something you'll like."] : ["Welcome to Glint"];

  useEffect(() => {
    if (!open) return;
    sessionStorage.setItem(SEEN, "1");
    let alive = true;
    const picked = returning ? pickSongs() : Promise.resolve([]);
    picked.then((tracks) => {
      // something already started (a glint:// link, "Open with Glint"): leave it playing
      if (!alive || !tracks.length || usePlayer.getState().playing) return;
      setSong(tracks[0]);
      playTracks(tracks, 0);
    });
    const timers = lines.map((_, i) => setTimeout(() => alive && setLit(i + 1), 350 + i * 1100));
    const close = setTimeout(() => alive && setOpen(false), returning ? 6200 : 2600);
    const skip = () => setOpen(false);
    window.addEventListener("keydown", skip, { once: true });
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      clearTimeout(close);
      window.removeEventListener("keydown", skip);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const art = song?.cover ? media(hiRes(song.cover) ?? song.cover) : null;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="welcome"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.6 } }}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-[100] flex cursor-pointer items-center overflow-hidden bg-bg"
        >
          {art && (
            <motion.img
              src={art}
              alt=""
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.35 }}
              transition={{ duration: 1.4 }}
              className="pointer-events-none absolute inset-0 size-full scale-125 object-cover blur-[90px] saturate-150"
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_80%_at_20%_60%,transparent,rgba(10,10,12,0.85))]" />
          <div className="drag absolute inset-x-0 top-0 h-10" />

          <div className="relative mx-auto w-full max-w-5xl px-16">
            {lines.map((text, i) => (
              <motion.div key={text} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.12, duration: 0.5 }}>
                <p
                  className={clsx(
                    "origin-left py-1.5 font-bold leading-tight tracking-tight transition-[color,transform] duration-700",
                    i === 0 ? "text-[64px]" : "text-[34px]",
                    lit > i ? "scale-100 text-white" : "scale-[0.97] text-white/25",
                  )}
                >
                  {text}
                </p>
              </motion.div>
            ))}

            <AnimatePresence>
              {song && lit >= lines.length && (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="mt-10 flex items-center gap-4">
                  <Cover src={song.cover} className="size-16 shadow-2xl" rounded="rounded-xl" />
                  <div className="min-w-0">
                    <p className="truncate text-xl font-bold tracking-tight">{song.title}</p>
                    <p className="truncate text-base text-white/55">{song.artist}</p>
                  </div>
                  <span className="ml-2 flex h-5 items-end gap-[3px]">
                    {[0, 1, 2].map((b) => (
                      <span key={b} className="w-[3px] rounded-full bg-white/80" style={{ height: "100%", animation: `eq ${0.5 + b * 0.15}s ease-in-out ${b * 0.1}s infinite alternate` }} />
                    ))}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
