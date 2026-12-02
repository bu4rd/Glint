/**
 * "Memory" pictures, drawn by the UI and saved as PNG:
 *  - page cards (artist / album / playlist): banner or artwork, name, badge, followers. 1200×630.
 *  - lyric cards: the lines you picked, the cover, title and artist, in the song's colours. 900×1125.
 * Rounded cards on a transparent picture with the Glint mark and the date, rendered at 2×.
 * Pictures are fetched by the Rust core and inlined, so the canvas may read them back.
 */
import { invoke } from "@tauri-apps/api/core";
import { toBlob } from "html-to-image";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const pic = (u?: string | null) => (u && /^(https:\/\/|glint-media:\/\/)/.test(u) ? u : null);
const color = (c?: string) => (c && /^(#[0-9a-f]{3,8}|hsl\([\d\s.%]+\)|rgb\([\d\s,.%]+\))$/i.test(c) ? c : "#3a3a44");

/** The app's bundled fonts (see index.css). */
const FONTS: Record<string, string> = {
  jakarta: "'Plus Jakarta Sans Variable'",
  serif: "'Playfair Display Variable', serif",
  grotesk: "'Space Grotesk Variable'",
  wide: "'Unbounded Variable'",
  mono: "'JetBrains Mono Variable', monospace",
  pixel: "'Pixelify Sans'",
  hand: "'Caveat Variable', cursive",
};

const LOGO = `<svg viewBox="384 384 470 420"><path fill="currentColor" d="M632 388 L636 446 C641 494 672 522 722 522 L800 522 A48 48 0 0 1 848 570 L752 570 C686 570 636 616 636 690 L635 800 L630 800 C620 724 608 667 540 667 L440 667 A48.5 48.5 0 0 1 432 570 C536 558 604 532 619 460 Z"/></svg>`;
const BADGE = `<svg viewBox="0 0 24 24" class="badge"><path fill="#3d91f4" d="M12 1.5l2.6 1.9 3.2-.1 1 3.1 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3.1-3.2-.1L12 22.5l-2.6-1.9-3.2.1-1-3.1-2.6-1.9 1-3.1-1-3.1 2.6-1.9 1-3.1 3.2.1z"/><path fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M7.8 12.3l2.8 2.8 5.6-5.8"/></svg>`;
const GRAIN = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>')}`;

/** Styles every card shares; scoped under `.gcard` so nothing leaks into the app. */
const BASE = `
.gcard,.gcard *{box-sizing:border-box;margin:0}
.gcard{position:relative;overflow:hidden;border-radius:36px;isolation:isolate;color:#fff;font-family:'Plus Jakarta Sans Variable',system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.gcard::before{content:"";position:absolute;inset:0;z-index:5;pointer-events:none;background:url("${GRAIN}");opacity:.09;mix-blend-mode:overlay}
.gcard::after{content:"";position:absolute;inset:0;z-index:6;pointer-events:none;border-radius:inherit;box-shadow:inset 0 0 0 1.5px rgb(255 255 255/.14),inset 0 1px 0 rgb(255 255 255/.22),inset 0 0 160px rgb(0 0 0/.35)}
.gcard .brand{position:absolute;z-index:7;top:38px;right:44px;text-align:right;filter:drop-shadow(0 4px 14px rgb(0 0 0/.45))}
.gcard .brand .logo{display:flex;align-items:center;justify-content:flex-end;gap:10px;font-weight:800;font-size:26px;letter-spacing:-.03em}
.gcard .brand svg{width:30px;height:30px}
.gcard .brand small{display:block;margin-top:6px;font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:rgb(255 255 255/.6)}
.gcard .badge{width:.55em;height:.55em;flex:none}`;

const brand = (what: string, date: string) => `<div class="brand"><div class="logo">${LOGO}glint</div><small>${esc(what)} · ${esc(date)}</small></div>`;
/** An image whose picture is filled in before rendering. */
const img = (cls: string, src: string) => `<img class="${cls}" data-src="${esc(src)}" alt="">`;

function page(c: Extract<MemoryCard, { kind: "page" }>, date: string) {
  const font = FONTS[c.font ?? "jakarta"] ?? FONTS.jakarta;
  const banner = pic(c.banner);
  const cover = pic(c.cover);
  const bg = banner ?? cover;
  const tint = color(c.color);
  const css = `
.gcard{width:1200px;height:630px;background:linear-gradient(135deg,${tint},#0a0a0c 80%)}
.gcard .bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 30%}
.gcard .bg.blur{inset:-60px;width:calc(100% + 120px);height:calc(100% + 120px);filter:blur(50px) saturate(1.4);opacity:.75}
.gcard .shade{position:absolute;inset:0;background:linear-gradient(90deg,rgb(10 10 12/.9),rgb(10 10 12/.35) 55%,rgb(10 10 12/0)),linear-gradient(0deg,rgb(10 10 12/.88),rgb(10 10 12/0) 60%),linear-gradient(180deg,rgb(10 10 12/.45),rgb(10 10 12/0) 30%)}
.gcard .glow{position:absolute;right:-120px;bottom:-160px;width:520px;height:520px;border-radius:50%;background:${tint};filter:blur(120px);opacity:.45}
.gcard .body{position:absolute;z-index:2;left:64px;right:64px;bottom:60px;display:flex;align-items:flex-end;gap:32px}
.gcard .cover{flex:none;width:190px;height:190px;border-radius:24px;object-fit:cover;box-shadow:0 24px 60px rgb(0 0 0/.55),0 0 0 1.5px rgb(255 255 255/.12)}.gcard .cover.round{border-radius:50%}
.gcard .label{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;background:rgb(255 255 255/.12);font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:rgb(255 255 255/.85)}
.gcard .label i{width:6px;height:6px;border-radius:50%;background:#fff}
.gcard h1{display:flex;align-items:center;gap:18px;margin-top:14px;font-family:${font},'Plus Jakarta Sans Variable';font-size:${c.title.length > 22 ? 64 : 88}px;line-height:1.05;font-weight:800;letter-spacing:-.035em;padding-bottom:.08em;text-shadow:0 6px 30px rgb(0 0 0/.35)}
.gcard h1 span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;padding-bottom:.1em}
.gcard .sub{margin-top:10px;font-size:26px;font-weight:600;color:rgb(255 255 255/.88)}`;
  const coverImg = !banner && cover ? img(`cover${c.round ? " round" : ""}`, cover) : banner && cover && !c.round ? img("cover", cover) : "";
  const text = `<div style="min-width:0">${c.label ? `<p class="label"><i></i>${esc(c.label)}</p>` : ""}<h1><span>${esc(c.title)}</span>${c.verified ? BADGE : ""}</h1>${c.sub ? `<p class="sub">${esc(c.sub)}</p>` : ""}</div>`;
  const body = `<div class="gcard">${bg ? img(`bg${banner ? "" : " blur"}`, bg) : ""}<div class="glow"></div><div class="shade"></div>${brand("Memory", date)}<div class="body">${coverImg}${text}</div></div>`;
  return { css, body, width: 1200, height: 630 };
}

function lyrics(c: Extract<MemoryCard, { kind: "lyrics" }>, date: string) {
  const lines = c.lines.slice(0, 8);
  const length = lines.join(" ").length;
  const size = length > 160 ? 40 : length > 90 ? 48 : 58;
  const tint = color(c.color);
  const cover = pic(c.cover);
  const css = `
.gcard{width:900px;height:1125px;padding:72px;display:flex;flex-direction:column;background:radial-gradient(120% 80% at 15% 0%,color-mix(in srgb,${tint} 92%,#fff 8%),color-mix(in srgb,${tint} 55%,#050506) 72%)}
.gcard .blob{position:absolute;left:-160px;bottom:-200px;width:600px;height:600px;border-radius:50%;background:color-mix(in srgb,${tint} 60%,#000);filter:blur(110px);opacity:.7}
.gcard .cover-bg{position:absolute;inset:-80px;width:calc(100% + 160px);height:calc(100% + 160px);object-fit:cover;filter:blur(90px) saturate(1.3);opacity:.35}
.gcard .song{position:relative;z-index:2;display:flex;align-items:center;gap:22px;max-width:560px}
.gcard .song img{width:104px;height:104px;border-radius:18px;object-fit:cover;box-shadow:0 14px 40px rgb(0 0 0/.35),0 0 0 1.5px rgb(255 255 255/.15)}
.gcard .song b{display:block;font-size:30px;font-weight:800;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:420px}
.gcard .song span{display:block;margin-top:4px;font-size:22px;font-weight:600;color:rgb(255 255 255/.75);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:420px}
.gcard .lines{position:relative;z-index:2;flex:1;display:flex;flex-direction:column;justify-content:center;gap:16px}
.gcard .quote{position:absolute;left:-18px;top:50%;transform:translateY(-78%);font-size:360px;line-height:1;font-weight:800;color:rgb(255 255 255/.1);font-family:Georgia,serif}
.gcard .lines p{position:relative;font-size:${size}px;line-height:1.15;font-weight:800;letter-spacing:-.025em;text-shadow:0 4px 24px rgb(0 0 0/.18)}
.gcard .foot{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:rgb(255 255 255/.6)}
.gcard .foot i{display:inline-block;width:40px;height:2px;margin-right:12px;vertical-align:middle;background:rgb(255 255 255/.5)}`;
  const body = `<div class="gcard">${cover ? img("cover-bg", cover) : ""}<div class="blob"></div>${brand("Lyrics", date)}<div class="song">${cover ? img("", cover) : ""}<div><b>${esc(c.title)}</b><span>${esc(c.artist)}</span></div></div><div class="lines"><span class="quote">“</span>${lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div><div class="foot"><span><i></i>${esc(c.artist)}</span><span>${esc(date)}</span></div></div>`;
  return { css, body, width: 900, height: 1125 };
}

/** Draws a card and answers its PNG. */
export async function renderCard(card: MemoryCard): Promise<Uint8Array> {
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const { css, body, width, height } = card.kind === "lyrics" ? lyrics(card, date) : page(card, date);
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;height:${height}px;pointer-events:none`;
  host.innerHTML = `<style>${BASE}${css}</style>${body}`;
  document.body.append(host);
  try {
    await Promise.all(
      [...host.querySelectorAll<HTMLImageElement>("img[data-src]")].map(async (el) => {
        const data = await invoke<string>("fetch_data_url", { url: el.dataset.src }).catch(() => null);
        if (!data) return el.remove();
        el.src = data;
        await el.decode().catch(() => undefined);
      }),
    );
    await document.fonts.ready;
    const node = host.querySelector<HTMLElement>(".gcard")!;
    const blob = await toBlob(node, { pixelRatio: 2, width, height, cacheBust: false });
    if (!blob) throw new Error("the picture couldn't be drawn");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    host.remove();
  }
}
