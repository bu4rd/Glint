import { API } from "./account";

const reach = (url: string) =>
  fetch(url, { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(6000) }).then(
    () => true,
    () => false,
  );

const glintUp = () =>
  fetch(`${API}/me`, { cache: "no-store", signal: AbortSignal.timeout(6000) }).then(
    (r) => r.status < 500,
    () => false,
  );

export async function diagnose(): Promise<string | null> {
  if (!navigator.onLine) return "You're offline. Check your internet connection.";
  const [web, glint, youtube] = await Promise.all([reach("https://www.cloudflare.com/cdn-cgi/trace"), glintUp(), reach("https://music.youtube.com/")]);
  if (!web && !glint && !youtube) return "Your internet isn't working right now. Check your connection.";
  if (!youtube) return "Something on your network is blocking YouTube Music. A VPN, firewall or school or work network may be the cause.";
  if (!glint) return "Glint's servers are having trouble right now. Your music still plays, and everything syncs once they're back.";
  return null;
}
