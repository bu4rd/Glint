import { useEffect, useState } from "react";
import { hashHue } from "./types";
import { media } from "./media";

const memo = new Map<string, string>();

/** Dominant, slightly boosted colour of a cover image (falls back to a hue from the seed). */
export function useCoverColor(url: string | null | undefined, seed = "") {
  const fallback = `hsl(${hashHue(seed || url || "glint")} 55% 45%)`;
  const [color, setColor] = useState(() => (url && memo.get(url)) || fallback);
  useEffect(() => {
    if (!url) return setColor(fallback);
    if (memo.has(url)) return setColor(memo.get(url)!);
    let alive = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 24;
        const g = c.getContext("2d")!;
        g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        let r = 0, gr = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const max = Math.max(d[i], d[i + 1], d[i + 2]);
          const min = Math.min(d[i], d[i + 1], d[i + 2]);
          const weight = 0.2 + (max - min) / 255; // favour saturated pixels
          r += d[i] * weight; gr += d[i + 1] * weight; b += d[i + 2] * weight; w += weight;
        }
        const out = boost(r / w, gr / w, b / w);
        memo.set(url, out);
        if (alive) setColor(out);
      } catch {
        if (alive) setColor(fallback);
      }
    };
    img.onerror = () => alive && setColor(fallback);
    img.src = media(url);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  return color;
}

function boost(r: number, g: number, b: number) {
  const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255;
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) {
    const R = r / 255, G = g / 255, B = b / 255;
    h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return `hsl(${Math.round(h)} ${Math.round(Math.min(1, s * 1.25 + 0.1) * 100)}% ${Math.round(Math.max(0.32, Math.min(0.55, l)) * 100)}%)`;
}

/** The same colour as useCoverColor, once (for share cards). */
export function coverColorOf(url: string | null | undefined, seed = ""): Promise<string> {
  const fallback = `hsl(${hashHue(seed || url || "glint")} 55% 45%)`;
  if (!url) return Promise.resolve(fallback);
  if (memo.has(url)) return Promise.resolve(memo.get(url)!);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 24;
        const g = c.getContext("2d")!;
        g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        let r = 0, gr = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const max = Math.max(d[i], d[i + 1], d[i + 2]);
          const min = Math.min(d[i], d[i + 1], d[i + 2]);
          const weight = 0.2 + (max - min) / 255;
          r += d[i] * weight; gr += d[i + 1] * weight; b += d[i + 2] * weight; w += weight;
        }
        const out = boost(r / w, gr / w, b / w);
        memo.set(url, out);
        resolve(out);
      } catch {
        resolve(fallback);
      }
    };
    img.onerror = () => resolve(fallback);
    img.src = media(url);
  });
}
