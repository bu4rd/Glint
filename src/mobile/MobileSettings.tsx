import clsx from "clsx";
import { BatteryCharging, ChevronRight, Disc3, LogOut, Mic2, Moon, Plus, SlidersHorizontal, UserRound, Wifi } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { openAccount } from "../components/AccountDialog";
import { logout, switchAccount, useAccount, MAX_ACCOUNTS } from "../lib/account";
import { useSettings } from "../lib/settings";
import { Settings } from "../pages/Settings";
import { usePower } from "./power";
import { openSheet } from "./Sheets";
import { useSleep } from "./sleep";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="mb-2 px-1 text-[13px] font-bold uppercase tracking-[0.12em] text-white/45">{title}</h2>
      <div className="overflow-hidden rounded-2xl bg-white/[0.05]">{children}</div>
    </section>
  );
}

function Item({ icon, title, hint, right, onClick }: { icon: ReactNode; title: string; hint?: string; right?: ReactNode; onClick?(): void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className="flex min-h-[60px] w-full items-center gap-3.5 border-b border-white/[0.06] px-4 py-3 text-left last:border-0 active:bg-white/[0.05]">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.08] text-white/85 [&>svg]:size-[18px]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold">{title}</span>
        {hint && <span className="block text-[13px] leading-snug text-white/50">{hint}</span>}
      </span>
      {right ?? (onClick && <ChevronRight className="size-5 shrink-0 text-white/35" />)}
    </Tag>
  );
}

function Switch({ on, onChange }: { on: boolean; onChange(v: boolean): void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!on);
      }}
      className={clsx("relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-white/20")}
    >
      <span className={clsx("absolute top-[2px] size-[27px] rounded-full bg-white shadow transition-[left]", on ? "left-[22px]" : "left-[2px]")} />
    </button>
  );
}

function Avatar({ src, name, size }: { src: string | null | undefined; name: string; size: string }) {
  return src ? (
    <img src={src} alt="" className={clsx(size, "shrink-0 rounded-full object-cover")} />
  ) : (
    <span className={clsx(size, "grid shrink-0 place-items-center rounded-full bg-white/10 font-bold")}>{name.slice(0, 1).toUpperCase()}</span>
  );
}

function Account() {
  const me = useAccount((s) => s.me);
  const token = useAccount((s) => s.token);
  const accounts = useAccount((s) => s.accounts);
  const go = useSettings((s) => s.go);
  if (!me)
    return (
      <div className="mt-6 rounded-2xl bg-white/[0.05] p-5 text-center">
        <p className="text-[17px] font-bold">Your Glint account</p>
        <p className="mt-1 text-[14px] text-white/55">Sync your library and get a profile people can find.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button onClick={() => openAccount("login")} className="h-12 rounded-full bg-white text-[15px] font-bold text-black">
            Log in
          </button>
          <button onClick={() => openAccount("register")} className="h-12 rounded-full bg-white/[0.1] text-[15px] font-bold">
            Sign up
          </button>
        </div>
      </div>
    );
  const others = accounts.filter((a) => a.token !== token);
  return (
    <>
      <button onClick={() => go({ page: "profile" })} className="mt-6 flex w-full items-center gap-4 rounded-2xl bg-white/[0.05] p-4 text-left active:bg-white/[0.08]">
        <Avatar src={me.avatar} name={me.name} size="size-14 text-xl" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[18px] font-bold">{me.name}</span>
          <span className="block truncate text-[14px] text-white/55">@{me.handle}</span>
        </span>
        <ChevronRight className="size-5 text-white/35" />
      </button>
      <Group title="Accounts">
        {others.map((a) => (
          <Item key={a.token} icon={<Avatar src={a.me.avatar} name={a.me.name} size="size-9" />} title={a.me.name} hint={`@${a.me.handle} · tap to switch`} onClick={() => switchAccount(a.token)} />
        ))}
        {accounts.length < MAX_ACCOUNTS && <Item icon={<Plus />} title="Add account" hint="Switch between up to three accounts" onClick={() => openAccount("login")} />}
        <Item icon={<LogOut />} title="Log out" hint={me.email} onClick={() => void logout()} />
      </Group>
    </>
  );
}

function sleepLabel(until: number | null, endOfTrack: boolean) {
  if (endOfTrack) return "End of song";
  if (!until) return "Off";
  return `${Math.max(1, Math.round((until - Date.now()) / 60_000))} min`;
}

export function MobileSettings() {
  const [all, setAll] = useState(false);
  const quality = useSettings((s) => s.ytQuality);
  const lyrics = useSettings((s) => s.onlineLyrics);
  const set = useSettings((s) => s.set);
  const setLyrics = useSettings((s) => s.setOnlineLyrics);
  const saver = usePower((s) => s.saver);
  const { until, endOfTrack } = useSleep();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => void window.glint?.appInfo().then((i) => setVersion(i.version)), []);

  if (all)
    return (
      <div className="h-full overflow-y-auto">
        <button onClick={() => setAll(false)} className="ml-4 mt-3 h-9 rounded-full bg-white/[0.08] px-4 text-[14px] font-bold">
          Done
        </button>
        <Settings />
      </div>
    );

  return (
    <div className="h-full overflow-y-auto px-4 pb-10 pt-14">
      <h1 className="text-[32px] font-extrabold tracking-[-0.03em]">Settings</h1>
      <Account />
      <Group title="Playback">
        <Item
          icon={<Wifi />}
          title="Data saver"
          hint={quality === "saver" ? "Lighter audio, uses about a third of the data" : "Best quality, uses more mobile data"}
          right={<Switch on={quality === "saver"} onChange={(v) => set({ ytQuality: v ? "saver" : "high" })} />}
        />
        <Item icon={<SlidersHorizontal />} title="Equalizer" hint="Presets, bands, speed and pitch" onClick={() => openSheet("sound")} />
        <Item icon={<Moon />} title="Sleep timer" right={<span className="text-[14px] font-semibold text-white/55">{sleepLabel(until, endOfTrack)}</span>} onClick={() => openSheet("sleep")} />
        <Item icon={<Mic2 />} title="Lyrics" hint="Find lyrics online for every song" right={<Switch on={lyrics} onChange={setLyrics} />} />
      </Group>
      <Group title="Device">
        <Item
          icon={<BatteryCharging />}
          title="Battery saver"
          hint="Turns off blur and glow effects"
          right={<Switch on={saver} onChange={(v) => usePower.setState({ saver: v })} />}
        />
      </Group>
      <Group title="More">
        <Item icon={<UserRound />} title="Edit profile" hint="Name, picture, bio and privacy" onClick={() => setAll(true)} />
        <Item icon={<Disc3 />} title="All settings" hint="Everything else Glint can do" onClick={() => setAll(true)} />
      </Group>
      <p className="mt-8 text-center text-[13px] text-white/35">Glint{version ? ` ${version}` : ""}</p>
    </div>
  );
}
