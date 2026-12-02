type IconProps = { className?: string };

export function ShuffleIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1.5 4.5h2.2c1.2 0 2.3.6 3 1.6l2.6 3.8c.7 1 1.8 1.6 3 1.6h2.2" />
      <path d="M1.5 11.5h2.2c1.2 0 2.3-.6 3-1.6l.3-.4M9.3 6.5l.3-.4c.7-1 1.8-1.6 3-1.6h2.2" />
      <path d="M13 2.7l1.8 1.8L13 6.3M13 9.7l1.8 1.8-1.8 1.8" />
    </svg>
  );
}

export function PrevIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden="true">
      <rect x="2.2" y="2.2" width="2" height="11.6" rx="0.8" />
      <path d="M13.8 2.9v10.2a.8.8 0 0 1-1.2.68L5.4 8.68a.8.8 0 0 1 0-1.36l7.2-5.1a.8.8 0 0 1 1.2.68z" />
    </svg>
  );
}

export function NextIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden="true">
      <rect x="11.8" y="2.2" width="2" height="11.6" rx="0.8" />
      <path d="M2.2 2.9v10.2a.8.8 0 0 0 1.2.68l7.2-5.1a.8.8 0 0 0 0-1.36l-7.2-5.1a.8.8 0 0 0-1.2.68z" />
    </svg>
  );
}

export function RepeatIcon({ className, one }: IconProps & { one?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5.5 3.5h5.3a3 3 0 0 1 3 3v2.7a3 3 0 0 1-3 3H5.2a3 3 0 0 1-3-3V6.5a3 3 0 0 1 1.4-2.5" />
      <path d="M9.3 1.8l1.7 1.7-1.7 1.7" />
      {one && <path d="M8 6.4v3.6M7 7.2l1-.8" strokeWidth="1.4" />}
    </svg>
  );
}

export function PlayIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden="true">
      <path d="M4.5 2.9v10.2a.9.9 0 0 0 1.37.77l8.1-5.1a.9.9 0 0 0 0-1.54l-8.1-5.1A.9.9 0 0 0 4.5 2.9z" />
    </svg>
  );
}

export function PauseIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden="true">
      <rect x="3.4" y="2.4" width="3.2" height="11.2" rx="0.9" />
      <rect x="9.4" y="2.4" width="3.2" height="11.2" rx="0.9" />
    </svg>
  );
}
