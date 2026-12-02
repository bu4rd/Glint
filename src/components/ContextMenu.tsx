import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { createPortal } from "react-dom";
import { create } from "zustand";

export interface MenuItem {
  label?: string;
  icon?: ReactNode;
  /** keyboard hint on the right, like Spotify's */
  hint?: string;
  danger?: boolean;
  run?(): void;
  sub?: MenuItem[];
  /** a line between groups */
  divider?: boolean;
}

const useMenu = create<{ at: { x: number; y: number } | null; items: MenuItem[] }>(() => ({ at: null, items: [] }));

/** Open the menu at the mouse: `onContextMenu={(e) => openMenu(e, items)}`. */
export function openMenu(e: React.MouseEvent | MouseEvent, items: MenuItem[]) {
  e.preventDefault();
  e.stopPropagation();
  useMenu.setState({ at: { x: e.clientX, y: e.clientY }, items });
}
const closeMenu = () => useMenu.setState({ at: null });

function List({ items, x, y, nested }: { items: MenuItem[]; x: number; y: number; nested?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [open, setOpen] = useState<number | null>(null);
  const [subAt, setSubAt] = useState<{ x: number; y: number } | null>(null);

  // keep it on screen; a submenu that doesn't fit on the right opens on the left
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let nx = x;
    let ny = y;
    // a submenu that doesn't fit on the right goes left of its parent (240 px wide + gaps)
    if (nx + r.width > window.innerWidth - 8) nx = nested ? x - r.width - 248 : window.innerWidth - r.width - 8;
    if (ny + r.height > window.innerHeight - 8) ny = Math.max(8, window.innerHeight - r.height - 8);
    setPos({ x: Math.max(8, nx), y: ny });
  }, [x, y, nested]);

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.1 }}
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-[80] w-60 origin-top-left rounded-xl border border-white/10 bg-[#1c1c1f]/98 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl"
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) =>
        it.divider ? (
          <div key={i} className="mx-2 my-1 h-px bg-white/[0.08]" />
        ) : (
          <button
            key={i}
            onMouseEnter={(e) => {
              setOpen(it.sub ? i : null);
              if (it.sub) {
                const r = e.currentTarget.getBoundingClientRect();
                setSubAt({ x: r.right + 4, y: r.top - 6 });
              }
            }}
            onClick={() => {
              if (it.sub) return;
              closeMenu();
              it.run?.();
            }}
            className={clsx(
              "flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition",
              open === i ? "bg-white/[0.08]" : "hover:bg-white/[0.08]",
              it.danger ? "text-red-300" : "text-white/90",
            )}
          >
            <span className="grid size-4 shrink-0 place-items-center text-white/80 [&>svg]:size-4">{it.icon}</span>
            <span className="flex-1 truncate">{it.label}</span>
            {it.hint && <span className="text-xs text-white/35">{it.hint}</span>}
            {it.sub && <ChevronRight className="size-4 text-white/60" />}
          </button>
        ),
      )}
      {/* outside this (animated, transformed) box, or its fixed position would be relative to it */}
      {open !== null && subAt && items[open]?.sub && createPortal(<List items={items[open].sub!} x={subAt.x} y={subAt.y} nested />, document.body)}
    </motion.div>
  );
}

export function ContextMenu() {
  const at = useMenu((s) => s.at);
  const items = useMenu((s) => s.items);
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => {
      if (e.type === "keydown") {
        const key = (e as KeyboardEvent).key;
        // the letter next to an item runs it (L = like, Q = queue…)
        const hit = items.find((it) => it.hint && it.hint.toLowerCase() === key.toLowerCase() && it.run);
        if (hit) {
          e.preventDefault();
          closeMenu();
          hit.run!();
          return;
        }
        if (key !== "Escape") return;
      }
      if (e.type === "mousedown" && (e.target as HTMLElement).closest?.(".fixed.z-\\[80\\]")) return;
      closeMenu();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    window.addEventListener("wheel", close, { passive: true });
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("wheel", close);
    };
  }, [at, items]);
  return <AnimatePresence>{at && <List key={`${at.x},${at.y}`} items={items} x={at.x} y={at.y} />}</AnimatePresence>;
}
