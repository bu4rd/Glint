import { useEffect } from "react";

/** What you searched for lately (newest first), so Home can suggest songs from it. */
const KEY = "glint-searches";

export const recentSearches = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};

function remember(q: string) {
  const norm = q.trim().toLowerCase();
  if (norm.length < 3 || /^https?:\/\//.test(norm)) return;
  // typing "pro", "prom", "prom queen": keep only the finished search
  const rest = recentSearches().filter((s) => s !== norm && !norm.startsWith(s) && !s.startsWith(norm));
  localStorage.setItem(KEY, JSON.stringify([norm, ...rest].slice(0, 15)));
  window.dispatchEvent(new Event("glint-searches"));
}

/** Remember `query` once it has stayed the same for a moment (not every key you type). */
export function useRememberSearch(query: string) {
  useEffect(() => {
    const t = setTimeout(() => remember(query), 1500);
    return () => clearTimeout(t);
  }, [query]);
}
