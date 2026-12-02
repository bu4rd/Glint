import { useRef, useSyncExternalStore } from "react";

/**
 * Is Glint on screen? Minimized (or fully covered) windows report "hidden". While hidden, Glint
 * only plays music: pages stop following the player, nothing new is fetched for them.
 */
const subscribe = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};
export const useVisible = () => useSyncExternalStore(subscribe, () => !document.hidden);

/** `value` as it was the last time the window was visible (so hidden pages don't redo work). */
export function useFrozenWhileHidden<T>(value: T): T {
  const visible = useVisible();
  const last = useRef(value);
  if (visible) last.current = value;
  return last.current;
}
