import { useEffect } from "react";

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

  const rest = recentSearches().filter((s) => s !== norm && !norm.startsWith(s) && !s.startsWith(norm));
  localStorage.setItem(KEY, JSON.stringify([norm, ...rest].slice(0, 15)));
  window.dispatchEvent(new Event("glint-searches"));
}

export function useRememberSearch(query: string) {
  useEffect(() => {
    const t = setTimeout(() => remember(query), 1500);
    return () => clearTimeout(t);
  }, [query]);
}
