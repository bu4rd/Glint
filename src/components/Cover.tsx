import { useState } from "react";
import clsx from "clsx";
import { media } from "../lib/media";

/** Artwork that loaded once: shown at once next time (no fade). */
const seen = new Set<string>();

/**
 * Album / artist / station artwork. While it loads, or when there is none, just a faint tile:
 * no made-up placeholder art. The image fades in when it's ready.
 */
export function Cover({ src, className, rounded = "rounded-xl" }: { src: string | null | undefined; seed?: string; className?: string; rounded?: string; mark?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const ok = !!src && failed !== src;
  const shown = ok && (loaded === src || seen.has(src!));
  return ok ? (
    <img
      src={media(src!)}
      alt=""
      draggable={false}
      decoding="async"
      loading="lazy"
      onLoad={() => {
        seen.add(src!);
        setLoaded(src!);
      }}
      onError={() => setFailed(src!)}
      className={clsx("bg-white/[0.04] object-cover transition-opacity duration-300", shown ? "opacity-100" : "opacity-0", rounded, className)}
    />
  ) : (
    <div className={clsx("bg-white/[0.04]", rounded, className)} />
  );
}
