import { Bug, Code2, Crown, FlaskConical, Gem, Gift, HeartHandshake, LifeBuoy, Rocket, ShieldHalf, Star, type LucideIcon } from "lucide-react";
import clsx from "clsx";
import type { BadgeId } from "../lib/users";

const BADGES: Record<Exclude<BadgeId, "verified">, { label: string; icon: LucideIcon; color: string }> = {
  owner: { label: "Owner", icon: Crown, color: "#f5c542" },
  team: { label: "Glint Team", icon: ShieldHalf, color: "#4ade80" },
  developer: { label: "Developer", icon: Code2, color: "#60a5fa" },
  support: { label: "Support", icon: LifeBuoy, color: "#f472b6" },
  bugHunter: { label: "Bug Hunter", icon: Bug, color: "#a3e635" },
  og: { label: "OG", icon: Gem, color: "#a78bfa" },
  beta: { label: "Beta Tester", icon: FlaskConical, color: "#fb923c" },
  gifter: { label: "Gifter", icon: Gift, color: "#fb7185" },
  contributor: { label: "Contributor", icon: HeartHandshake, color: "#1cffa4" },
  premium: { label: "Premium", icon: Star, color: "#ffffff" },
  booster: { label: "Server Booster", icon: Rocket, color: "#f47fff" },
};

export function Verified({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-label="Verified artist" role="img">
      <path
        fill="#3d91f4"
        d="M12 1.5l2.6 1.9 3.2-.1 1 3.1 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3.1-3.2-.1L12 22.5l-2.6-1.9-3.2.1-1-3.1-2.6-1.9 1-3.1-1-3.1 2.6-1.9 1-3.1 3.2.1z"
      />
      <path fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="M7.8 12.3l2.8 2.8 5.6-5.8" />
    </svg>
  );
}

export function Badges({ ids, size = "md" }: { ids: BadgeId[]; size?: "sm" | "md" }) {
  const shown = ids.filter((id): id is Exclude<BadgeId, "verified"> => id in BADGES);
  if (!shown.length) return null;
  return (
    <span
      className={clsx(
        "inline-flex shrink-0 items-center rounded-lg bg-white/[0.07] ring-1 ring-inset ring-white/[0.06]",
        size === "sm" ? "gap-1 px-1.5 py-1" : "gap-1.5 px-2 py-1.5",
      )}
    >
      {shown.map((id) => {
        const { label, icon: Icon, color } = BADGES[id];
        return (
          <span key={id} title={label} className="grid place-items-center">
            <Icon className={size === "sm" ? "size-3.5" : "size-[18px]"} style={{ color, fill: `${color}33` }} strokeWidth={2.2} />
          </span>
        );
      })}
    </span>
  );
}
