import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Check, ClipboardPaste, FileJson, Heart, Link2, Loader2, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";
import clsx from "clsx";
import { MOD } from "../platform/os";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Cover } from "./Cover";
import { useLibrary } from "../lib/library";
import { go } from "../lib/settings";
import { toTrack } from "../lib/sources";
import { BRAND_NAMES, BRAND_PATHS, type Brand } from "../lib/brands";

const IMPORT_LINK =
  /(open\.spotify\.com\/(intl-[a-z-]+\/)?(playlist|album|track)\/|spotify:(playlist|album):|spotify\.link\/|deezer\.(com|page\.link)\/|link\.deezer\.com\/|tidal\.com\/|music\.apple\.com\/|tiktok\.com\/|bandcamp\.com\/)/i;

export const isImportLink = (s: string) => IMPORT_LINK.test(s.trim()) && !/\s/.test(s.trim());

type Service = Brand | "any";
const SERVICES: Service[] = ["spotify", "applemusic", "youtubemusic", "youtube", "soundcloud", "deezer", "tidal", "tiktok", "bandcamp", "any"];

const HINTS: Record<Service, { placeholder: string; hint: string }> = {
  spotify: { placeholder: "https://open.spotify.com/playlist/…", hint: "A playlist, album or song link." },
  applemusic: { placeholder: "https://music.apple.com/…/playlist/…", hint: "A public playlist or album link." },
  youtubemusic: { placeholder: "https://music.youtube.com/playlist?list=…", hint: "A playlist or album link." },
  youtube: { placeholder: "https://www.youtube.com/watch?v=…", hint: "A playlist, or a video. Glint picks up every song in its tracklist." },
  soundcloud: { placeholder: "https://soundcloud.com/…/sets/…", hint: "A playlist, album or track link." },
  deezer: { placeholder: "https://www.deezer.com/playlist/…", hint: "A playlist, album or song link." },
  tidal: { placeholder: "https://tidal.com/browse/playlist/…", hint: "A public playlist, album or song link." },
  tiktok: { placeholder: "https://www.tiktok.com/@…/video/…", hint: "A video link. Glint finds the song it uses." },
  bandcamp: { placeholder: "https://….bandcamp.com/album/…", hint: "An album or track link." },
  any: {
    placeholder: "A link from any music site, or paste a list of songs (Artist - Title, one per line)",
    hint: "Works with most music sites and tracklists.",
  },
};

const useImport = create<{ open: boolean; input: string }>()(() => ({ open: false, input: "" }));

export const openImport = (input = "") => useImport.setState({ open: true, input });

type Step =
  | { kind: "pick" }
  | { kind: "ask"; service: Service }
  | { kind: "working"; done: number; total: number }
  | { kind: "done"; pid: string | null; result: Imported; liked: boolean }
  | { kind: "error"; service: Service; message: string };

export function BrandIcon({ brand, className }: { brand: Brand; className?: string }) {
  const d = BRAND_PATHS[brand];
  const glyph = (fill: string, extra?: string) => <path d={d} fill={fill} transform={extra} />;
  switch (brand) {
    case "spotify":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="11" fill="#000" />
          {glyph("#1ED760")}
        </svg>
      );
    case "applemusic":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="am" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FA586A" />
              <stop offset="1" stopColor="#FB233B" />
            </linearGradient>
          </defs>
          <rect x="1" y="1" width="22" height="22" rx="5" fill="#fff" />
          {glyph("url(#am)")}
        </svg>
      );
    case "youtubemusic":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="11.5" fill="#fff" />
          {glyph("#FF0000")}
        </svg>
      );
    case "youtube":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="4" y="6" width="16" height="12" fill="#fff" />
          {glyph("#FF0000")}
        </svg>
      );
    case "tiktok":
      return (
        <svg viewBox="-2 -2 28 28" className={className} aria-hidden="true">
          <rect x="-2" y="-2" width="28" height="28" rx="7" fill="#000" />
          {glyph("#25F4EE", "translate(-0.6 -0.6)")}
          {glyph("#FE2C55", "translate(0.6 0.6)")}
          {glyph("#fff")}
        </svg>
      );
    case "soundcloud":
      return (
        <svg viewBox="-3 -3 30 30" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="sc" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FF8800" />
              <stop offset="1" stopColor="#FF3300" />
            </linearGradient>
          </defs>
          <rect x="-3" y="-3" width="30" height="30" rx="7" fill="url(#sc)" />
          {glyph("#fff")}
        </svg>
      );
    case "deezer":
      return (
        <svg viewBox="-3 -3 30 30" className={className} aria-hidden="true">
          <rect x="-3" y="-3" width="30" height="30" rx="7" fill="#000" />
          {glyph("#A238FF")}
        </svg>
      );
    case "tidal":
      return (
        <svg viewBox="-3 -3 30 30" className={className} aria-hidden="true">
          <rect x="-3" y="-3" width="30" height="30" rx="7" fill="#000" />
          {glyph("#fff")}
        </svg>
      );
    default:
      return (
        <svg viewBox="-3 -3 30 30" className={className} aria-hidden="true">
          <rect x="-3" y="-3" width="30" height="30" rx="7" fill="#1DA0C3" />
          {glyph("#fff")}
        </svg>
      );
  }
}

function ServiceIcon({ service, className }: { service: Service; className?: string }) {
  if (service !== "any") return <BrandIcon brand={service} className={className} />;
  return (
    <span className={clsx("grid place-items-center rounded-[22%] bg-white/[0.1]", className)}>
      <Link2 className="size-1/2" />
    </span>
  );
}

const label = (s: Service) => (s === "any" ? "Any link or list" : BRAND_NAMES[s]);

export function ImportDialog() {
  const { open, input: initial } = useImport();
  const [input, setInput] = useState("");
  const [step, setStep] = useState<Step>({ kind: "pick" });
  const [likeThem, setLikeThem] = useState(true);

  useEffect(() => {
    if (!open) return;
    setInput(initial);
    setStep(initial ? { kind: "ask", service: "any" } : { kind: "pick" });
    if (initial && isImportLink(initial)) void run(() => window.glint!.imports.link(initial.trim()), false);
  }, [open]);

  const close = () => step.kind !== "working" && useImport.setState({ open: false });

  async function run(job: () => Promise<Imported | null>, liked: boolean, service: Service = "any") {
    const bridge = window.glint?.imports;
    if (!bridge) return setStep({ kind: "error", service, message: "Importing needs the Glint desktop app." });
    setStep({ kind: "working", done: 0, total: 0 });
    const stop = bridge.onProgress((p) => setStep((s) => (s.kind === "working" ? { kind: "working", ...p } : s)));
    try {
      const result = await job();
      if (!result) return setStep({ kind: "ask", service });
      if (!result.tracks.length) throw new Error("None of its songs could be found.");
      const lib = useLibrary.getState();
      const tracks = result.tracks.map(toTrack);
      if (liked) {
        lib.likeMany(tracks);
        return setStep({ kind: "done", pid: null, result, liked });
      }
      const pid = lib.createPlaylist(result.name, tracks);
      const from = result.service === "text" || result.service === "web" ? "" : ` from ${BRAND_NAMES[result.service as Brand] ?? result.service}`;
      lib.updatePlaylist(pid, {
        cover: result.cover ?? null,
        owner: result.owner ?? undefined,
        description: `Imported${from}${result.owner ? ` · by ${result.owner}` : ""}`,
      });
      setStep({ kind: "done", pid, result, liked });
    } catch (e) {
      setStep({ kind: "error", service, message: String(e instanceof Error ? e.message : e).replace(/^Error: /, "") });
    } finally {
      stop();
    }
  }

  const service = step.kind === "ask" || step.kind === "error" ? step.service : null;
  const ready = input.trim().length > 3;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[80] grid place-items-center bg-black/60"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && close()}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ type: "spring", bounce: 0.25, duration: 0.45 }}
            className="w-[520px] rounded-3xl border border-white/10 bg-surface p-6 shadow-2xl shadow-black/70"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                {service && (
                  <button
                    onClick={() => setStep({ kind: "pick" })}
                    aria-label="Back"
                    className="grid size-9 shrink-0 place-items-center rounded-xl text-white/60 hover:bg-white/[0.08] hover:text-white"
                  >
                    <ArrowLeft className="size-4" />
                  </button>
                )}
                {service && <ServiceIcon service={service} className="size-10" />}
                <div>
                  <h2 className="text-lg font-bold tracking-[-0.02em]">{service ? `Import from ${label(service)}` : "Import music"}</h2>
                  <p className="text-xs text-white/45">
                    {service ? HINTS[service].hint : "Bring your playlists over. Glint finds every song on YouTube Music."}
                  </p>
                </div>
              </div>
              {step.kind !== "working" && (
                <button
                  onClick={close}
                  aria-label="Close"
                  className="grid size-9 shrink-0 place-items-center rounded-xl text-white/60 hover:bg-white/[0.08] hover:text-white"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            {step.kind === "pick" && (
              <div className="grid grid-cols-5 gap-2">
                {SERVICES.map((s) => (
                  <button
                    key={s}
                    onClick={() => (setInput(""), setStep({ kind: "ask", service: s }))}
                    className="focus-ring flex flex-col items-center gap-2 rounded-2xl p-3 text-center transition hover:bg-white/[0.06]"
                  >
                    <ServiceIcon service={s} className="size-11" />
                    <span className="text-[11px] font-semibold leading-tight text-white/75">{label(s)}</span>
                  </button>
                ))}
              </div>
            )}

            {service && (
              <>
                {service === "spotify" && (
                  <SpotifyLiked
                    likeThem={likeThem}
                    setLikeThem={setLikeThem}
                    onClipboard={() => run(() => window.glint!.imports.clipboard(), likeThem, "spotify")}
                    onFile={() => run(() => window.glint!.imports.file(), likeThem, "spotify")}
                  />
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (ready) void run(() => window.glint!.imports.link(input.trim()), false, service);
                  }}
                >
                  {service === "any" ? (
                    <textarea
                      autoFocus
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder={HINTS[service].placeholder}
                      rows={5}
                      className="w-full resize-none rounded-xl bg-white/[0.06] px-4 py-3 text-sm outline-none ring-1 ring-inset ring-white/10 placeholder:text-white/30 focus:ring-white/30"
                    />
                  ) : (
                    <input
                      autoFocus
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder={HINTS[service].placeholder}
                      className="h-12 w-full rounded-xl bg-white/[0.06] px-4 text-sm outline-none ring-1 ring-inset ring-white/10 placeholder:text-white/30 focus:ring-white/30"
                    />
                  )}
                  {step.kind === "error" && <p className="mt-2 text-sm text-red-400">{step.message}</p>}
                  <div className="mt-4 flex gap-2">
                    <button
                      disabled={!ready}
                      className="h-11 flex-1 rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90 disabled:bg-white/15 disabled:text-white/40"
                    >
                      Import
                    </button>
                    {service === "any" && (
                      <button
                        type="button"
                        onClick={() => run(() => window.glint!.imports.file(), false)}
                        className="flex h-11 items-center gap-2 rounded-xl bg-white/[0.07] px-4 text-sm font-semibold transition hover:bg-white/[0.12]"
                      >
                        <FileJson className="size-4" /> From a file
                      </button>
                    )}
                  </div>
                </form>
              </>
            )}

            {step.kind === "working" && (
              <div className="py-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-semibold">
                    <Loader2 className="size-4 animate-spin" /> {step.total ? "Finding the songs…" : "Reading the songs…"}
                  </span>
                  {step.total > 0 && (
                    <span className="tabular-nums text-white/50">
                      {step.done} / {step.total}
                    </span>
                  )}
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-white transition-[width] duration-300"
                    style={{ width: `${step.total ? (step.done / step.total) * 100 : 4}%` }}
                  />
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
                      <Check className="size-4 text-white" /> {step.result.tracks.length} songs {step.liked ? "added to your Liked songs" : "added"}
                      {step.result.missing.length > 0 && ` · ${step.result.missing.length} not found`}
                    </p>
                  </div>
                </div>
                {step.result.missing.length > 0 && (
                  <details className="mt-3 text-sm text-white/50">
                    <summary className="cursor-pointer select-none hover:text-white/80">Songs that couldn't be found</summary>
                    <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto pl-1">
                      {step.result.missing.map((m, i) => (
                        <li key={i} className="truncate">
                          {m}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <button
                  onClick={() => {
                    useImport.setState({ open: false });
                    go(step.pid ? { page: "playlist", id: step.pid } : { page: "liked" });
                  }}
                  className="mt-4 h-11 w-full rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90"
                >
                  {step.pid ? "Open playlist" : "Open Liked songs"}
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Stepper({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white/10 text-[11px] font-bold">{n}</span>
      <span className="min-w-0 flex-1 text-sm text-white/70">{children}</span>
    </li>
  );
}

function SpotifyLiked({
  likeThem,
  setLikeThem,
  onClipboard,
  onFile,
}: {
  likeThem: boolean;
  setLikeThem(v: boolean): void;
  onClipboard(): void;
  onFile(): void;
}) {
  return (
    <div className="mb-4 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-inset ring-white/[0.06]">
      <p className="mb-3 flex items-center gap-2 text-sm font-bold">
        <Heart className="size-4 fill-[#1ED760] text-[#1ED760]" /> Liked Songs from this PC
      </p>
      <ol className="space-y-2.5">
        <Stepper n={1}>
          <button
            onClick={() => void openUrl("spotify:collection:tracks").catch(() => undefined)}
            className="font-semibold text-white underline-offset-2 hover:underline"
          >
            Open Liked Songs in Spotify
          </button>
        </Stepper>
        <Stepper n={2}>
          Click any song, then press <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-xs font-semibold">{MOD}</kbd> +{" "}
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-xs font-semibold">A</kbd> and{" "}
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-xs font-semibold">{MOD}</kbd> +{" "}
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-xs font-semibold">C</kbd>
        </Stepper>
        <Stepper n={3}>Come back and import what you copied</Stepper>
      </ol>
      <div className="mt-4 flex gap-2">
        <button
          onClick={onClipboard}
          className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#1ED760] text-sm font-bold text-black transition hover:brightness-110"
        >
          <ClipboardPaste className="size-4" /> Import copied songs
        </button>
        <button
          onClick={onFile}
          title="Your Spotify data export (YourLibrary.json)"
          className="flex h-10 items-center gap-2 rounded-xl bg-white/[0.07] px-3.5 text-sm font-semibold transition hover:bg-white/[0.12]"
        >
          <FileJson className="size-4" /> Data export
        </button>
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-white/55">
        <input type="checkbox" checked={likeThem} onChange={(e) => setLikeThem(e.target.checked)} className="accent-[#1ED760]" /> Add them to my Liked songs (no
        extra playlist)
      </label>
    </div>
  );
}
