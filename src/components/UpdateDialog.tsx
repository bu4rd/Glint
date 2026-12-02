import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Sparkles } from "lucide-react";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";

const SKIPPED = "glint-update-skipped";
const EVERY = 6 * 3600_000;

type State = { update: AppUpdate | null; open: boolean };
const useUpdate = create<State>()(() => ({ update: null, open: false }));

export async function checkForUpdates(manual = false): Promise<AppUpdate | null> {
  const bridge = window.glint?.updates;
  if (!bridge) return null;
  const update = await bridge.check().catch(() => null);
  if (update && (manual || localStorage.getItem(SKIPPED) !== `${update.version}+${update.build}`)) useUpdate.setState({ update, open: true });
  return update;
}

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith("**") ? <b key={i} className="font-semibold text-white">{part.slice(2, -2)}</b> : part.startsWith("`") ? <code key={i} className="rounded bg-white/10 px-1 text-[12px]">{part.slice(1, -1)}</code> : <Fragment key={i}>{part}</Fragment>,
  );
}

function Notes({ markdown }: { markdown: string }) {
  const lines = markdown.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return <p className="text-sm text-white/50">Fixes and improvements.</p>;
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const heading = /^#{1,6}\s+(.*)$/.exec(line);
        if (heading) return <p key={i} className="pt-2 text-[11px] font-bold uppercase tracking-[0.14em] text-white/40 first:pt-0">{heading[1]}</p>;
        const bullet = /^[-*]\s+(.*)$/.exec(line);
        if (bullet)
          return (
            <p key={i} className="flex gap-2.5 text-sm leading-relaxed text-white/75">
              <span className="mt-[9px] size-1 shrink-0 rounded-full bg-white/40" />
              <span>{inline(bullet[1])}</span>
            </p>
          );
        return <p key={i} className="text-sm leading-relaxed text-white/75">{inline(line)}</p>;
      })}
    </div>
  );
}

const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;

export function UpdateDialog() {
  const { update, open } = useUpdate();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const first = setTimeout(() => void checkForUpdates(), 8000);
    const again = setInterval(() => void checkForUpdates(), EVERY);
    return () => (clearTimeout(first), clearInterval(again));
  }, []);

  const later = () => {
    if (progress) return;
    if (update) localStorage.setItem(SKIPPED, `${update.version}+${update.build}`);
    useUpdate.setState({ open: false });
  };

  const install = async () => {
    if (!update || !window.glint?.updates) return;
    setError(null);
    setProgress({ done: 0, total: update.size });
    const stop = window.glint.updates.onProgress(setProgress);
    try {
      await window.glint.updates.install(update.url);
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e).replace(/^Error: /, ""));
      setProgress(null);
    } finally {
      stop();
    }
  };

  const pct = progress?.total ? Math.min(100, (progress.done / progress.total) * 100) : 0;
  return (
    <AnimatePresence>
      {open && update && (
        <motion.div className="fixed inset-0 z-[85] grid place-items-center bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && later()}>
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ type: "spring", bounce: 0.25, duration: 0.45 }}
            className="w-[460px] overflow-hidden rounded-3xl border border-white/10 bg-[#121214] shadow-2xl shadow-black/70"
          >
            <div className="relative px-6 pb-5 pt-6">
              <div className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-white/[0.06] blur-3xl" />
              <span className="grid size-11 place-items-center rounded-2xl bg-white text-black">
                <Sparkles className="size-5" />
              </span>
              <h2 className="mt-4 text-xl font-bold tracking-[-0.02em]">{update.sameVersion ? "An update for Glint is here" : `Glint ${update.version} is here`}</h2>
              <p className="mt-1 text-sm text-white/45">
                {update.sameVersion ? `Glint ${update.version} · build ${update.build}` : `You have ${update.current}`}
                {update.date && ` · released ${new Date(update.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`}
              </p>
            </div>
            <div className="max-h-72 overflow-y-auto border-y border-white/[0.06] bg-white/[0.02] px-6 py-4">
              <Notes markdown={update.notes} />
            </div>
            <div className="px-6 py-5">
              {progress ? (
                <div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 font-semibold">
                      <Loader2 className="size-4 animate-spin" /> {pct >= 100 ? "Installing… Glint restarts by itself" : "Downloading…"}
                    </span>
                    {progress.total > 0 && <span className="tabular-nums text-white/45">{mb(progress.done)} / {mb(progress.total)}</span>}
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-white transition-[width] duration-200" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              ) : (
                <>
                  {error && <p className="mb-3 text-sm text-red-400">{error}</p>}
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={later} className="h-11 rounded-xl bg-white/[0.08] text-sm font-semibold ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.14]">
                      Later
                    </button>
                    <button onClick={install} className="h-11 rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90">
                      Update now
                    </button>
                  </div>
                  {update.size > 0 && <p className="mt-3 text-center text-[11px] text-white/35">{mb(update.size)} · your library and settings stay</p>}
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
