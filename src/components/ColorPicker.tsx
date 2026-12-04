import { Pipette } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

type Hsv = { h: number; s: number; v: number };

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

export function toHsv(hex: string): Hsv {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: ((h * 60) + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}

export function toHex({ h, s, v }: Hsv) {
  const f = (k: number) => {
    const x = (k + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(x, 4 - x, 1))) * 255);
  };
  return `#${[f(5), f(3), f(1)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function drag(e: ReactPointerEvent<HTMLDivElement>, onMove: (x: number, y: number) => void) {
  const el = e.currentTarget;
  const move = (ev: PointerEvent | ReactPointerEvent) => {
    const r = el.getBoundingClientRect();
    onMove(clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height));
  };
  move(e);
  el.setPointerCapture(e.pointerId);
  const up = () => (el.removeEventListener("pointermove", move), el.removeEventListener("pointerup", up));
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
}

export function ColorPicker({ value, onChange }: { value: string; onChange(hex: string): void }) {
  const [hsv, setHsv] = useState(() => toHsv(value));
  const [text, setText] = useState(value);
  const last = useRef(value);

  useEffect(() => {
    if (value.toLowerCase() === last.current.toLowerCase()) return;
    last.current = value;
    setHsv(toHsv(value));
    setText(value);
  }, [value]);

  const commit = (next: Hsv) => {
    setHsv(next);
    const hex = toHex(next);
    last.current = hex;
    setText(hex);
    onChange(hex);
  };

  const pick = async () => {
    const Dropper = (window as unknown as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!Dropper) return;
    const { sRGBHex } = await new Dropper().open().catch(() => ({ sRGBHex: "" }));
    if (sRGBHex) commit(toHsv(sRGBHex));
  };

  return (
    <div className="space-y-3">
      <div
        onPointerDown={(e) => drag(e, (x, y) => commit({ ...hsv, s: x, v: 1 - y }))}
        className="relative h-36 cursor-crosshair touch-none rounded-xl"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}
      >
        <span className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: toHex(hsv) }} />
      </div>
      <div
        onPointerDown={(e) => drag(e, (x) => commit({ ...hsv, h: x * 360 }))}
        className="relative h-3.5 cursor-pointer touch-none rounded-full"
        style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
      >
        <span className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]" style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      <div className="flex h-11 items-center gap-3 rounded-xl bg-white/[0.06] px-3 ring-1 ring-inset ring-white/[0.06]">
        <span className="size-6 shrink-0 rounded-md ring-1 ring-inset ring-white/15" style={{ background: toHex(hsv) }} />
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (/^#?[0-9a-f]{6}$/i.test(e.target.value.trim())) commit(toHsv(e.target.value));
          }}
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent font-mono text-sm uppercase outline-none"
        />
        <button onClick={() => void pick()} aria-label="Pick a color from the screen" title="Pick a color from the screen" className="grid size-8 place-items-center rounded-lg text-white/60 transition hover:bg-white/10 hover:text-white">
          <Pipette className="size-4" />
        </button>
      </div>
    </div>
  );
}
