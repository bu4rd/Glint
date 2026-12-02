import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost";

export function Button({ variant = "secondary", className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...rest}
      className={clsx(
        "focus-ring inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50",
        variant === "primary" && "bg-white text-black hover:bg-white/90",
        variant === "secondary" && "bg-white/[0.06] text-fg ring-1 ring-inset ring-line hover:bg-white/[0.1]",
        variant === "ghost" && "text-muted hover:bg-white/[0.06] hover:text-fg",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      className={clsx(
        "focus-ring inline-flex size-10 items-center justify-center rounded-xl text-muted transition hover:bg-white/[0.07] hover:text-fg",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange(v: T): void; items: { value: T; label: ReactNode }[] }) {
  return (
    <div className="flex items-center gap-1">
      {items.map((it) => (
        <button
          key={it.value}
          onClick={() => onChange(it.value)}
          className={clsx(
            "focus-ring relative h-9 rounded-lg px-3 text-sm font-medium transition",
            value === it.value ? "bg-white/[0.08] text-fg" : "text-muted hover:text-fg",
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-muted">{children}</span>;
}
