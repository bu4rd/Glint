const agent = navigator.userAgent;

export const os: "windows" | "mac" | "linux" = /Windows/.test(agent) ? "windows" : /Mac/.test(agent) ? "mac" : "linux";
export const mac = os === "mac";
export const MOD = mac ? "⌘" : "Ctrl";
export const ALT = mac ? "⌥" : "Alt";

export const modKey = (e: KeyboardEvent | React.KeyboardEvent) => (mac ? e.metaKey : e.ctrlKey);
