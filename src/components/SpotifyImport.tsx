import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { Cover } from "./Cover";
import { useLibrary } from "../lib/library";
import { go } from "../lib/settings";
import { toTrack } from "../lib/sources";

const SPOTIFY_LINK = /(open\.spotify\.com\/(intl-[a-z-]+\/)?(playlist|album)\/|spotify:(playlist|album):)[A-Za-z0-9]{22}/;

export const isSpotifyLink = (s: string) => SPOTIFY_LINK.test(s.trim());

const useImport = create<{ open: boolean; url: string }>()(() => ({ open: false, url: "" }));

/** Opens the Spotify import, optionally with a link already filled in. */
export const openSpotifyImport = (url = "") => useImport.setState({ open: true, url });

type Step = { kind: "ask" } | { kind: "working"; done: number; total: number } | { kind: "done"; pid: string; result: SpotifyImport } | { kind: "error"; message: string };

export function SpotifyLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#1ed760" />
      <path d="M6.2 9.4c3.8-1.1 8.2-.8 11.5 1.1M6.8 12.6c3.1-.9 6.6-.6 9.3.9M7.4 15.6c2.5-.7 5.1-.5 7.2.7" fill="none" stroke="#000" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function SpotifyImportDialog() {
  const { open, url: initial } = useImport();
  const [url, setUrl] = useState("");
  const [step, setStep] = useState<Step>({ kind: "ask" });

  useEffect(() => {
    if (!open) return;
    setUrl(initial);
    setStep({ kind: "ask" });
    if (initial && isSpotifyLink(initial)) void start(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => step.kind !== "working" && useImport.setState({ open: false });

  async function start(link: string) {
    const bridge = window.glint?.spotify;
    if (!bridge) return setStep({ kind: "error", message: "Importing needs the Glint desktop app." });
    setStep({ kind: "working", done: 0, total: 0 });
    const stop = bridge.onProgress((p) => setStep((s) => (s.kind === "working" ? { kind: "working", ...p } : s)));
    try {
      const result = await bridge.import(link.trim());
      if (!result.tracks.length) throw new Error("None of its songs could be found.");
      const lib = useLibrary.getState();
      const pid = lib.createPlaylist(result.name, result.tracks.map(toTrack));
      lib.updatePlaylist(pid, {
        cover: result.cover ?? null,
        owner: result.owner ?? undefined,
        description: `Imported from Spotify${result.owner ? ` · by ${result.owner}` : ""}`,
      });
      setStep({ kind: "done", pid, result });
    } catch (e) {
      setStep({ kind: "error", message: String(e instanceof Error ? e.message : e).replace(/^Error: /, "") });
    } finally {
      stop();
    }
  }

  const valid = isSpotifyLink(url);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] grid place-items-center bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ type: "spring", bounce: 0.25, duration: 0.45 }}
            className="w-[480px] rounded-3xl border border-white/10 bg-[#121214] p-6 shadow-2xl shadow-black/70"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <SpotifyLogo className="size-10" />
                <div>
                  <h2 className="text-lg font-bold tracking-[-0.02em]">Import from Spotify</h2>
                  <p className="text-xs text-white/45">A playlist or album link. Glint finds every song on YouTube Music.</p>
                </div>
              </div>
              {step.kind !== "working" && (
                <button onClick={close} aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-xl text-white/60 hover:bg-white/[0.08] hover:text-white">
                  <X className="size-4" />
                </button>
              )}
            </div>

            {(step.kind === "ask" || step.kind === "error") && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (valid) void start(url);
                }}
              >
                <input
                  autoFocus
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://open.spotify.com/playlist/…"
                  className="h-12 w-full rounded-xl bg-white/[0.06] px-4 text-sm outline-none ring-1 ring-inset ring-white/10 placeholder:text-white/30 focus:ring-white/30"
                />
                {step.kind === "error" && <p className="mt-2 text-sm text-red-400">{step.message}</p>}
                <button disabled={!valid} className="mt-4 h-11 w-full rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90 disabled:bg-white/15 disabled:text-white/40">
                  Import
                </button>
              </form>
            )}

            {step.kind === "working" && (
              <div className="py-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-semibold">
                    <Loader2 className="size-4 animate-spin" /> {step.total ? "Finding the songs…" : "Reading the playlist…"}
                  </span>
                  {step.total > 0 && <span className="tabular-nums text-white/50">{step.done} / {step.total}</span>}
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-white transition-[width] duration-300" style={{ width: `${step.total ? (step.done / step.total) * 100 : 4}%` }} />
                </div>
              </div>
            )}

            {step.kind === "done" && (
              <div>
                <div className="flex items-center gap-4 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-inset ring-white/[0.06]">
                  <Cover src={step.result.cover} seed={step.result.name} className="size-16 shrink-0" rounded="rounded-xl" />
                  <div className="min-w-0">
                    <p className="truncate font-bold">{step.result.name}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-sm text-white/55">
                      <Check className="size-4 text-white" /> {step.result.tracks.length} songs added
                      {step.result.missing.length > 0 && ` · ${step.result.missing.length} not found`}
                    </p>
                  </div>
                </div>
                {step.result.missing.length > 0 && (
                  <details className="mt-3 text-sm text-white/50">
                    <summary className="cursor-pointer select-none hover:text-white/80">Songs that couldn't be found</summary>
                    <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto pl-1">
                      {step.result.missing.map((m) => (
                        <li key={m} className="truncate">{m}</li>
                      ))}
                    </ul>
                  </details>
                )}
                <button
                  onClick={() => {
                    useImport.setState({ open: false });
                    go({ page: "playlist", id: step.pid });
                  }}
                  className="mt-4 h-11 w-full rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90"
                >
                  Open playlist
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
