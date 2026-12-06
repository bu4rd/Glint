const agent = navigator.userAgent;

export const os: "windows" | "mac" | "linux" = /Windows/.test(agent) ? "windows" : /Mac/.test(agent) ? "mac" : "linux";
export const mac = os === "mac";
export const MOD = mac ? "⌘" : "Ctrl";
export const ALT = mac ? "⌥" : "Alt";

export const modKey = (e: KeyboardEvent | React.KeyboardEvent) => (mac ? e.metaKey : e.ctrlKey);

export const phone = /iPhone|iPod|Android/.test(agent) || (/Mac/.test(agent) && navigator.maxTouchPoints > 1);
