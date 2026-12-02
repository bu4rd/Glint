import { useRef, useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};
export const useVisible = () => useSyncExternalStore(subscribe, () => !document.hidden);

export function useFrozenWhileHidden<T>(value: T): T {
  const visible = useVisible();
  const last = useRef(value);
  if (visible) last.current = value;
  return last.current;
}
