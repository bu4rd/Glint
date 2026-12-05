import { create } from "zustand";
import { API } from "./account";

const KEY = "glint-blocked";

const saved = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
};

export const useBlocked = create<{ ids: Set<string> }>(() => ({ ids: new Set(saved()) }));

export const isBlocked = (id: string) => useBlocked.getState().ids.has(id);
export const allowed = <T extends { id: string }>(list: T[]) => (useBlocked.getState().ids.size ? list.filter((t) => !isBlocked(t.id)) : list);

async function refresh() {
  const ids: string[] | null = await fetch(`${API}/catalog/blocked`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (!Array.isArray(ids)) return;
  localStorage.setItem(KEY, JSON.stringify(ids));
  useBlocked.setState({ ids: new Set(ids) });
}

export function initBlocked() {
  void refresh();
  setInterval(() => void refresh(), 10 * 60_000);
}
