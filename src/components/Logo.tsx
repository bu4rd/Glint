export const GLINT_PATH =
  "M632 388 L636 446 C641 494 672 522 722 522 L800 522 A48 48 0 0 1 848 570 L752 570 C686 570 636 616 636 690 L635 800 L630 800 C620 724 608 667 540 667 L440 667 A48.5 48.5 0 0 1 432 570 C536 558 604 532 619 460 Z";

export function GlintMark({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="384 384 470 420" className={className} aria-hidden>
      <path d={GLINT_PATH} fill="currentColor" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <GlintMark className="size-[22px] text-white" />
      <span className="text-[19px] font-semibold tracking-[-0.02em] text-white">glint</span>
    </div>
  );
}
