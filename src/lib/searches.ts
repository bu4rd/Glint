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

const PICKS = "glint-search-picks";

export const recentPicks = (): import("./types").Track[] => {
  try {
    return JSON.parse(localStorage.getItem(PICKS) ?? "[]");
  } catch {
    return [];
  }
};

function savePicks(list: import("./types").Track[]) {
  localStorage.setItem(PICKS, JSON.stringify(list.slice(0, 20)));
  window.dispatchEvent(new Event("glint-searches"));
}

export function rememberPick(t: import("./types").Track) {
  if (t.kind === "radio") return;
  savePicks([t, ...recentPicks().filter((p) => p.id !== t.id)]);
}

export const forgetPick = (id: string) => savePicks(recentPicks().filter((p) => p.id !== id));
export const clearPicks = () => savePicks([]);
