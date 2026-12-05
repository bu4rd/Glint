import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { API, adminPanel, useAccount } from "../lib/account";

export function AdminPage() {
  const admin = useAccount((s) => !!s.me?.admin);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!admin) return;
    adminPanel().then(setUrl, (e) => setError(e instanceof Error ? e.message : "Couldn't open the admin panel."));
  }, [admin]);

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== API || e.data?.glint !== "open" || !/^https:\/\//.test(e.data.url ?? "")) return;
      window.open(e.data.url, "_blank");
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);

  if (!admin) return <p className="px-10 pt-28 text-sm text-white/45">This page doesn't exist.</p>;
  return (
    <div className="absolute inset-0 px-3 pb-3 pt-16">
      {url ? (
        <iframe src={url} title="Glint Admin" className="size-full rounded-2xl bg-[#0c0c0e] ring-1 ring-inset ring-white/[0.06]" />
      ) : (
        <div className="grid size-full place-items-center text-sm text-white/45">{error ?? <Loader2 className="size-5 animate-spin" />}</div>
      )}
    </div>
  );
}
