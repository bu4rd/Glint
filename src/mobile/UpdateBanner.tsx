import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { AnimatePresence, motion } from "framer-motion";
import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { usePlayer } from "../lib/player";

const restart = () => invoke<boolean>("ui_apply").then((ok) => ok && location.reload());

export function UpdateBanner() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const off = listen("ui-updated", () => setReady(true));
    return () => void off.then((f) => f());
  }, []);
  useEffect(() => {
    if (!ready) return;
    const quiet = () => document.hidden && !usePlayer.getState().playing && void restart();
    document.addEventListener("visibilitychange", quiet);
    return () => document.removeEventListener("visibilitychange", quiet);
  }, [ready]);
  return (
    <AnimatePresence>
      {ready && (
        <motion.button
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          onClick={() => void restart()}
          className="mx-auto mb-2 flex h-10 w-fit items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-bold text-black shadow-lg shadow-black/40"
        >
          <Sparkles className="size-4" /> New version ready, tap to restart
        </motion.button>
      )}
    </AnimatePresence>
  );
}
