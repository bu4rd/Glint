import { usePlayer } from "./player";

/** Make a memory card picture and save it (asks where) or copy it. */
export async function exportCard(card: MemoryCard, name: string, mode: "save" | "copy") {
  const bridge = window.glint;
  if (!bridge?.exportCard) return;
  usePlayer.setState({ notice: "Making the picture…" });
  const res = await bridge.exportCard({ card, name, mode }).catch(() => ({ ok: false }) as { ok: boolean; path?: string; copied?: boolean });
  const notice = !res.ok ? null : res.copied ? "Picture copied. Paste it anywhere." : `Saved ${res.path?.split(/[\\/]/).pop() ?? ""}`;
  usePlayer.setState({ notice });
  if (res.path) bridge.revealFile(res.path);
  if (notice) setTimeout(() => usePlayer.getState().notice === notice && usePlayer.setState({ notice: null }), 3500);
}
