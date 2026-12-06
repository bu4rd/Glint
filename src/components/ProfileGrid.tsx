import { motion } from "framer-motion";
import { Check, Eye, EyeOff, GripVertical, ListMusic } from "lucide-react";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { Cover } from "./Cover";
import { PROFILE_LAYOUT, useSettings, type ProfileBlock, type ProfileLayout } from "../lib/settings";
import { phone } from "../platform/os";

type Column = keyof ProfileLayout;

const ALL: ProfileBlock[] = ["now", "tracks", "saved", "recent", "artists", "playlists"];

function normalize(layout: ProfileLayout): ProfileLayout {
  const seen = new Set<ProfileBlock>();
  const keep = (list: ProfileBlock[] = []) => list.filter((b) => ALL.includes(b) && !seen.has(b) && !!seen.add(b));
  const out = { left: keep(layout.left), right: keep(layout.right), hidden: keep(layout.hidden) };
  for (const b of ALL) if (!seen.has(b)) out[PROFILE_LAYOUT.left.includes(b) ? "left" : "right"].push(b);
  return out;
}

export function ProfileGrid({ blocks, editable }: { blocks: Record<ProfileBlock, ReactNode>; editable: boolean }) {
  const saved = useSettings((s) => s.profileLayout);
  const set = useSettings((s) => s.set);
  const layout = normalize(saved ?? PROFILE_LAYOUT);
  const [dragging, setDragging] = useState<ProfileBlock | null>(null);
  const [over, setOver] = useState<{ col: Column; at: number } | null>(null);

  const move = (block: ProfileBlock, col: Column, at: number) => {
    const next: ProfileLayout = { left: [...layout.left], right: [...layout.right], hidden: [...layout.hidden] };
    for (const c of ["left", "right", "hidden"] as Column[]) {
      const i = next[c].indexOf(block);
      if (i >= 0) {
        next[c].splice(i, 1);
        if (c === col && i < at) at--;
      }
    }
    next[col].splice(at, 0, block);
    set({ profileLayout: next });
  };

  const drop = (col: Column, at: number) => (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragging) move(dragging, col, at);
    setDragging(null);
    setOver(null);
  };

  const item = (b: ProfileBlock, col: Column, i: number) => (
    <div
      key={b}
      draggable={editable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        setDragging(b);
      }}
      onDragEnd={() => (setDragging(null), setOver(null))}
      onDragOver={(e) => {
        if (!dragging) return;
        e.preventDefault();
        const box = e.currentTarget.getBoundingClientRect();
        const at = e.clientY > box.top + box.height / 2 ? i + 1 : i;
        if (over?.col !== col || over.at !== at) setOver({ col, at });
      }}
      onDrop={(e) => drop(col, over?.col === col ? over.at : i)(e)}
      className={clsx(
        "group/block relative transition-opacity",
        dragging === b && "opacity-40",
        col === "hidden" && "opacity-60 hover:opacity-100",
        over?.col === col && over.at === i && "before:absolute before:inset-x-3 before:-top-2.5 before:h-0.5 before:rounded-full before:bg-accent",
        over?.col === col && over.at === i + 1 && "after:absolute after:inset-x-3 after:-bottom-2.5 after:h-0.5 after:rounded-full after:bg-accent",
      )}
    >
      {editable && (
        <div className="absolute right-3 top-3 z-10 flex gap-1 opacity-0 transition group-hover/block:opacity-100">
          <span
            title="Drag to move"
            className="grid size-8 cursor-grab place-items-center rounded-full bg-black/60 text-white/70 backdrop-blur active:cursor-grabbing"
          >
            <GripVertical className="size-4" />
          </span>
          <button
            onClick={() => move(b, col === "hidden" ? (PROFILE_LAYOUT.left.includes(b) ? "left" : "right") : "hidden", col === "hidden" ? 99 : 0)}
            title={col === "hidden" ? "Show on profile" : "Hide from profile"}
            className="grid size-8 place-items-center rounded-full bg-black/60 text-white/70 backdrop-blur transition hover:text-white"
          >
            {col === "hidden" ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
          </button>
        </div>
      )}
      {blocks[b]}
    </div>
  );

  const column = (col: Column) => (
    <div
      className="min-h-24 space-y-4"
      onDragOver={(e) => {
        if (!dragging) return;
        e.preventDefault();
        if (!layout[col].length && over?.col !== col) setOver({ col, at: 0 });
      }}
      onDrop={drop(col, over?.col === col ? over.at : layout[col].length)}
    >
      {layout[col].map((b, i) => item(b, col, i))}
    </div>
  );

  return (
    <>
      <div className={clsx("grid items-start gap-4", phone ? "grid-cols-1" : "grid-cols-2")}>
        {column("left")}
        {column("right")}
      </div>
      {editable && (layout.hidden.length > 0 || dragging) && (
        <section className="mt-6 rounded-3xl border border-dashed border-white/15 p-4">
          <div className="mb-3 flex items-center justify-between px-1">
            <p className="flex items-center gap-2 text-[17px] font-bold">
              <EyeOff className="size-4" /> Hidden
            </p>
            <p className="text-sm text-white/45">Only you can see these</p>
          </div>
          <div
            className={clsx("grid min-h-16 items-start gap-4", phone ? "grid-cols-1" : "grid-cols-2")}
            onDragOver={(e) => dragging && e.preventDefault()}
            onDrop={drop("hidden", layout.hidden.length)}
          >
            {layout.hidden.map((b, i) => item(b, "hidden", i))}
          </div>
        </section>
      )}
    </>
  );
}

export interface PickItem {
  id: string;
  title: string;
  sub: string;
  cover: string | null;
  round?: boolean;
}

export function PickDialog({
  title,
  empty,
  items,
  picked,
  onSave,
  onClose,
}: {
  title: string;
  empty: string;
  items: PickItem[];
  picked: string[];
  onSave(ids: string[]): void;
  onClose(): void;
}) {
  const [ids, setIds] = useState(picked.filter((id) => items.some((i) => i.id === id)));
  const flip = (id: string) => setIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : list.length < 4 ? [...list, id] : list));
  return createPortal(
    <motion.div
      className="fixed inset-0 z-[90] grid place-items-center bg-black/60"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ type: "spring", bounce: 0.25, duration: 0.4 }}
        className="flex h-[min(520px,calc(100dvh-48px))] w-[min(440px,calc(100vw-24px))] flex-col rounded-3xl border border-white/10 bg-surface p-5 shadow-2xl shadow-black/70"
      >
        <div className="mb-3 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-[-0.02em]">{title}</h2>
            <p className="text-sm text-white/50">From 1 to 4, in the order you pick them</p>
          </div>
          <span className="rounded-lg bg-white/[0.08] px-2.5 py-1 text-sm font-bold tabular-nums text-white/70">{ids.length} / 4</span>
        </div>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {items.length ? (
            items.map((it) => {
              const n = ids.indexOf(it.id);
              return (
                <button
                  key={it.id}
                  onClick={() => flip(it.id)}
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-xl p-1.5 text-left transition hover:bg-white/[0.06]",
                    n < 0 && ids.length >= 4 && "opacity-40",
                  )}
                >
                  {it.cover ? (
                    <Cover src={it.cover} seed={it.title} className="size-11 shrink-0" rounded={it.round ? "rounded-full" : "rounded-md"} mark={false} />
                  ) : (
                    <span className="grid size-11 shrink-0 place-items-center rounded-md bg-white/[0.08]">
                      <ListMusic className="size-5 text-white/60" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{it.title}</span>
                    <span className="block truncate text-sm text-white/50">{it.sub}</span>
                  </span>
                  <span
                    className={clsx(
                      "grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold",
                      n >= 0 ? "bg-accent text-black" : "ring-2 ring-inset ring-white/20",
                    )}
                  >
                    {n >= 0 && n + 1}
                  </span>
                </button>
              );
            })
          ) : (
            <p className="grid h-full place-items-center text-sm text-white/45">{empty}</p>
          )}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            onClick={onClose}
            className="h-11 rounded-xl bg-white/[0.08] text-sm font-semibold ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.14]"
          >
            Cancel
          </button>
          <button
            onClick={() => (onSave(ids), onClose())}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-black transition hover:brightness-110"
          >
            <Check className="size-4" /> Save
          </button>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
