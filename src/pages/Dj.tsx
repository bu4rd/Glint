import { ArrowUp } from "lucide-react";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import { Cover } from "../components/Cover";
import { askDj, topArtists, useDj } from "../lib/dj";
import { playTracks, usePlayer } from "../lib/player";
import { useSettings } from "../lib/settings";

const HEADLINE = {
  idle: "What do you want to hear?",
  thinking: "Finding your vibe…",
  talking: null,
  playing: null,
};

export function Dj() {
  const { phase, set, error, request } = useDj();
  const voice = useSettings((s) => s.djVoice);
  const setSettings = useSettings((s) => s.set);
  const current = usePlayer((s) => s.current()?.id);
  const [text, setText] = useState("");
  const busy = phase === "thinking" || phase === "talking";

  const ideas = useMemo(() => {
    const [a, b] = topArtists(2);
    return [a ? `Songs like ${a}` : "Something new I'd love", b ? `${b} type beat, but new artists` : "Late night drive", "Hype workout energy"];
  }, []);

  const send = (value: string) => {
    if (!value.trim() || busy) return;
    setText("");
    void askDj(value);
  };

  return (
    <div className="relative flex h-full flex-col items-center overflow-y-auto px-8 pb-10">
      <div className="absolute right-8 top-4 flex rounded-full bg-white/[0.05] p-1 ring-1 ring-inset ring-white/[0.06]">
        {(["male", "female"] as const).map((v) => (
          <button
            key={v}
            onClick={() => setSettings({ djVoice: v })}
            className={clsx(
              "rounded-full px-3.5 py-1 text-xs font-semibold capitalize transition",
              voice === v ? "bg-white text-black" : "text-white/55 hover:text-white",
            )}
          >
            {v}
          </button>
        ))}
      </div>

      <div className="flex w-full max-w-2xl flex-1 flex-col items-center pt-10">
        <div className={clsx("dj-orb", `dj-${phase}`)}>
          <span />
          <span />
          <span />
        </div>

        <div className="mt-10 min-h-[88px] text-center">
          <AnimatePresence mode="wait">
            {HEADLINE[phase] && (
              <motion.p
                key={phase}
                initial={{ opacity: 0, y: 8, filter: "blur(6px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: -6, filter: "blur(6px)" }}
                transition={{ duration: 0.45 }}
                className="text-balance text-[34px] font-bold tracking-tight"
              >
                {HEADLINE[phase]}
              </motion.p>
            )}
          </AnimatePresence>
          {request && phase !== "idle" && <p className="mt-2 text-sm text-white/40">You asked for {request}</p>}
          {error && <p className="mt-2 text-sm text-red-300/90">{error}</p>}
        </div>

        <form
          onSubmit={(e) => (e.preventDefault(), send(text))}
          className="mt-6 flex w-full items-center gap-2 rounded-full bg-white/[0.06] p-1.5 pl-5 ring-1 ring-inset ring-white/[0.08] transition focus-within:bg-white/[0.08] focus-within:ring-white/20"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ask for a vibe, an artist or a moment"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-white/35"
          />
          <button
            type="submit"
            disabled={!text.trim() || busy}
            aria-label="Ask the DJ"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-black transition enabled:hover:scale-105 disabled:opacity-30"
          >
            <ArrowUp className="size-[18px]" strokeWidth={2.5} />
          </button>
        </form>

        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {ideas.map((idea) => (
            <button
              key={idea}
              onClick={() => send(idea)}
              disabled={busy}
              className="rounded-full bg-white/[0.04] px-3.5 py-1.5 text-[13px] font-medium text-white/65 ring-1 ring-inset ring-white/[0.06] transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
            >
              {idea}
            </button>
          ))}
        </div>

        {set.length > 0 && phase === "playing" && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="mt-12 w-full">
            <p className="mb-3 text-sm font-semibold text-white/50">Your set</p>
            <div className="grid grid-cols-2 gap-1">
              {set.map((t, i) => (
                <button
                  key={t.id}
                  onClick={() => playTracks(set, i)}
                  className={clsx("flex items-center gap-3 rounded-xl p-2 text-left transition hover:bg-white/[0.05]", current === t.id && "bg-white/[0.07]")}
                >
                  <Cover src={t.cover} className="size-10 shrink-0" rounded="rounded-lg" />
                  <span className="min-w-0">
                    <span className={clsx("block truncate text-sm font-semibold", current === t.id && "text-white")}>{t.title}</span>
                    <span className="block truncate text-xs text-white/50">{t.artist}</span>
                  </span>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}
