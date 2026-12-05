import { memo, useEffect, useMemo } from "react";
import { useCoverColor } from "../lib/color";
import { Cover } from "./Cover";
import { usePlayer } from "../lib/player";
import { useSettings } from "../lib/settings";
import { applyTheme, themeOf } from "../lib/themes";

const FLAKES = Array.from({ length: 36 }, (_, i) => ({
  left: (i * 37) % 100,
  size: 3 + ((i * 7) % 5),
  duration: 9 + ((i * 13) % 11),
  delay: -((i * 5.3) % 20),
  drift: ((i * 11) % 40) - 20,
  opacity: 0.35 + ((i * 3) % 6) / 10,
}));

const Snow = memo(function Snow() {
  return (
    <div aria-hidden="true" className="snow pointer-events-none fixed inset-0 z-[25] overflow-hidden">
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className="snowflake"
          style={{
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            opacity: f.opacity,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
            ["--drift" as string]: `${f.drift}px`,
          }}
        />
      ))}
    </div>
  );
});

const COVER_VARS: [string, number, string][] = [
  ["--color-bg", 34, "#0b0a0a"],
  ["--color-panel", 30, "#090808"],
  ["--color-surface", 40, "#121010"],
  ["--color-surface-2", 48, "#1a1717"],
];

function CoverTint() {
  const t = usePlayer((s) => s.current());
  const color = useCoverColor(t?.cover, t?.album || t?.title);
  useEffect(() => {
    const root = document.documentElement.style;
    for (const [name, amount, base] of COVER_VARS) root.setProperty(name, `color-mix(in oklab, ${color} ${amount}%, ${base})`);
    root.setProperty("--color-accent", color);
  }, [color]);
  useEffect(() => () => applyTheme(useSettings.getState().theme), []);
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {t?.cover && (
        <div className="absolute inset-0 scale-125 opacity-45 blur-[100px] saturate-150">
          <Cover src={t.cover} className="size-full" rounded="" />
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-br from-transparent via-black/20 to-black/55" />
    </div>
  );
}

export function ThemeLayer() {
  const id = useSettings((s) => s.theme);
  const custom = useSettings((s) => s.custom);
  const theme = useMemo(() => themeOf(id), [id, custom]);
  const snow = useSettings((s) => s.snowfall) ?? !!theme.snow;
  return (
    <>
      {theme.cover && <CoverTint />}
      {theme.glow && !theme.cover && <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: theme.glow }} />}
      {snow && <Snow />}
    </>
  );
}
