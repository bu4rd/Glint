import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, ExternalLink, Loader2, X } from "lucide-react";
import { useEffect, useState, useRef } from "react";
import clsx from "clsx";
import { create } from "zustand";
import { GlintMark } from "./Logo";
import { useSettings } from "../lib/settings";
import { openUrl } from "@tauri-apps/plugin-opener";

const openLink = (url: string) => void openUrl(url).catch(() => window.open(url, "_blank"));

export const useSignIn = create<{ open: boolean }>(() => ({ open: false }));
export const openYoutubeSignIn = () => useSignIn.setState({ open: true });

export const useYoutube = create<{ status: YoutubeStatus }>(() => ({ status: { state: "signed-out" } }));
window.glint?.youtube?.status().then((status) => useYoutube.setState({ status }));
window.glint?.youtube?.onStatus((status) => useYoutube.setState({ status }));

const syncQuality = () => window.glint?.youtube?.quality(useSettings.getState().ytQuality === "saver");
syncQuality();
useSettings.subscribe((s, old) => s.ytQuality !== old.ytQuality && syncQuality());

function Splash({ tone = "white" }: { tone?: string }) {
  const dots = Array.from({ length: 14 }, (_, i) => (i / 14) * Math.PI * 2);
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center">
      {[0, 0.12].map((d) => (
        <motion.span
          key={d}
          className="absolute size-20 rounded-full border-2"
          style={{ borderColor: tone }}
          initial={{ scale: 0.5, opacity: 0.8 }}
          animate={{ scale: 2.6, opacity: 0 }}
          transition={{ duration: 0.9, delay: d, ease: "easeOut" }}
        />
      ))}
      {dots.map((a, i) => (
        <motion.span
          key={i}
          className="absolute size-2 rounded-full"
          style={{ background: tone }}
          initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
          animate={{ x: Math.cos(a) * (i % 2 ? 90 : 64), y: Math.sin(a) * (i % 2 ? 90 : 64), opacity: 0, scale: 0.3 }}
          transition={{ duration: 0.8, ease: "easeOut", delay: 0.08 }}
        />
      ))}
    </div>
  );
}

export function YoutubeSignIn() {
  const open = useSignIn((s) => s.open);
  const status = useYoutube((s) => s.status);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const close = () => {
    if (status.state === "waiting") window.glint?.youtube?.cancel();
    useSignIn.setState({ open: false });
  };

  useEffect(() => {
    if (!open || status.state === "signed-in" || status.state === "waiting") return;
    setError(null);
    window.glint?.youtube
      ?.signIn()
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : "Couldn't reach YouTube."),
      );
  }, [open]);

  useEffect(() => {
    if (!open || status.state !== "signed-in") return;
    const t = setTimeout(() => useSignIn.setState({ open: false }), 2200);
    return () => clearTimeout(t);
  }, [open, status.state]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const code = status.state === "waiting" ? status.code : null;
  const link = code ? `${code.verificationUrl}?user_code=${encodeURIComponent(code.userCode)}` : "https://www.google.com/device";

  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !code || opened.current === code.userCode) return;
    opened.current = code.userCode;
    void navigator.clipboard.writeText(code.userCode).catch(() => {});
    openLink(link);
  }, [open, code, link]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] grid place-items-center bg-black/60 backdrop-blur-md"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && close()}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: "spring", bounce: 0.28, duration: 0.55 }}
            className="relative w-[440px] overflow-hidden rounded-3xl border border-white/10 bg-surface/95 p-8 text-center shadow-2xl shadow-black/70"
          >
            <div className="pointer-events-none absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-white/[0.07] blur-3xl" />
            <button
              onClick={close}
              aria-label="Close"
              className="absolute right-4 top-4 grid size-8 place-items-center rounded-lg text-white/50 transition hover:bg-white/[0.08] hover:text-white"
            >
              <X className="size-4" />
            </button>

            <div className="relative mx-auto grid size-20 place-items-center">
              <Splash key={status.state === "signed-in" ? "done" : "open"} />
              <motion.div
                key={status.state === "signed-in" ? "ok" : "logo"}
                initial={{ scale: 0.3, rotate: -20, opacity: 0 }}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={{ type: "spring", bounce: 0.5, duration: 0.7 }}
                className={clsx(
                  "relative grid size-20 place-items-center",
                  status.state === "signed-in"
                    ? "rounded-full bg-accent text-black shadow-xl shadow-accent/20"
                    : "text-white drop-shadow-[0_0_24px_rgba(255,255,255,0.35)]",
                )}
              >
                {status.state === "signed-in" ? <Check className="size-9" strokeWidth={3} /> : <GlintMark className="size-16" />}
              </motion.div>
            </div>

            {status.state === "signed-in" ? (
              <>
                <h2 className="mt-6 text-2xl font-bold tracking-[-0.03em]">You're signed in</h2>
                <p className="mt-2 text-sm text-white/55">{status.name ? `As ${status.name}. ` : ""}Age-restricted songs play now.</p>
              </>
            ) : (
              <>
                <h2 className="mt-6 text-2xl font-bold tracking-[-0.03em]">
                  <button onClick={() => openLink(link)} className="cursor-pointer transition hover:text-white/80">
                    Sign in to YouTube
                  </button>
                </h2>
                <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-white/55">
                  Lets Glint play age-restricted songs. Google opens in your browser with this code ready, just pick your account. You never type your password
                  into Glint.
                </p>

                <div className="mt-6 flex min-h-16 items-center justify-center gap-1.5">
                  {code ? (
                    code.userCode.split("").map((ch, i) =>
                      ch === "-" || ch === " " ? (
                        <span key={i} className="w-2" />
                      ) : (
                        <motion.span
                          key={i}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.15 + i * 0.04 }}
                          className="grid h-14 w-10 place-items-center rounded-xl bg-white/[0.07] font-mono text-2xl font-bold ring-1 ring-inset ring-white/10"
                        >
                          {ch}
                        </motion.span>
                      ),
                    )
                  ) : error || status.state === "error" ? (
                    <p className="text-sm text-red-300">{error ?? (status.state === "error" ? status.message : "")}</p>
                  ) : (
                    <Loader2 className="size-6 animate-spin text-white/40" />
                  )}
                </div>

                <div className="mt-6 flex gap-2">
                  <button
                    onClick={() => openLink(link)}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-40"
                  >
                    <ExternalLink className="size-4" /> Sign in with Google
                  </button>
                  <button
                    disabled={!code}
                    onClick={() => code && navigator.clipboard.writeText(code.userCode).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
                    aria-label="Copy code"
                    title="Copy code"
                    className="grid size-11 place-items-center rounded-xl bg-white/[0.08] text-white/80 ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.14] hover:text-white disabled:opacity-40"
                  >
                    {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  </button>
                </div>
                {(status.state === "error" || error) && (
                  <button
                    onClick={() => (setError(null), window.glint?.youtube?.signIn().catch(() => setError("Couldn't reach YouTube.")))}
                    className="mt-3 text-xs font-semibold text-white/60 hover:text-white"
                  >
                    Get a new code
                  </button>
                )}
                {code && (
                  <p className="mt-4 flex items-center justify-center gap-2 text-xs text-white/40">
                    <span className="size-1.5 animate-pulse rounded-full bg-white/60" /> Waiting for you to enter the code…
                  </p>
                )}
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
