import { create } from "zustand";
import { persist } from "zustand/middleware";

export const usePower = create<{ saver: boolean }>()(persist<{ saver: boolean }>(() => ({ saver: true }), { name: "glint-battery-saver" }));

const apply = (on: boolean) => document.documentElement.classList.toggle("lite", on);
apply(usePower.getState().saver);
usePower.subscribe((s) => apply(s.saver));
