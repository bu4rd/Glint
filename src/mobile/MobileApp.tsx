import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { ChevronLeft, House, Library as LibraryIcon, Search as SearchIcon, type LucideIcon } from "lucide-react";
import { useEffect } from "react";
import { ThemeLayer } from "../components/ThemeLayer";
import { AccountDialog } from "../components/AccountDialog";
import { Toasts } from "../components/ImportToast";
import { TrackToasts } from "../components/TrackToasts";
import { YoutubeSignIn } from "../components/YoutubeSignIn";
import { PlaylistEditor } from "../components/PlaylistEditor";
import { ShareDialog } from "../components/ShareDialog";
import { ContextMenu } from "../components/ContextMenu";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Welcome } from "../components/Welcome";
import { TasteSetup } from "../components/TasteSetup";
import { SaveSheet } from "../components/SaveSheet";
import { DiscordGate } from "../components/DiscordGate";
import { Page } from "../Page";
import { useSettings, type Route } from "../lib/settings";
import { usePlayer } from "../lib/player";
import { useRadioNowPlaying } from "../lib/radio";
import { startStats } from "../lib/stats";
import { MobileHome } from "./MobileHome";
import { MobileLibrary } from "./MobileLibrary";
import { MiniPlayer } from "./MiniPlayer";
import { FullPlayer } from "./FullPlayer";
import { MobileSettings } from "./MobileSettings";
import { Sheets } from "./Sheets";
import { UpdateBanner } from "./UpdateBanner";
import "./power";

type Tab = "home" | "search" | "library";

const TABS: { tab: Tab; label: string; icon: LucideIcon }[] = [
  { tab: "home", label: "Home", icon: House },
  { tab: "search", label: "Search", icon: SearchIcon },
  { tab: "library", label: "Library", icon: LibraryIcon },
];

const LIBRARY_PAGES = new Set(["library", "liked", "recent", "local", "playlist", "album"]);

function tabOf(route: Route): Tab | null {
  if (route.page === "home" || route.page === "search") return route.page;
  return LIBRARY_PAGES.has(route.page) ? "library" : null;
}

function TabBar({ active }: { active: Tab | null }) {
  const go = useSettings((s) => s.go);
  return (
    <nav className="grid grid-cols-3 pb-1 pt-2">
      {TABS.map(({ tab, label, icon: Icon }) => (
        <button
          key={tab}
          onClick={() => go({ page: tab })}
          className={clsx("flex flex-col items-center gap-1 py-1 text-[11px] font-semibold transition", active === tab ? "text-white" : "text-white/45")}
        >
          <Icon className="size-6" strokeWidth={active === tab ? 2.4 : 1.8} />
          {label}
        </button>
      ))}
    </nav>
  );
}

function Screen({ route }: { route: Route }) {
  if (route.page === "home") return <MobileHome />;
  if (route.page === "library") return <MobileLibrary />;
  if (route.page === "settings") return <MobileSettings />;
  return <Page route={route} />;
}

export function MobileApp() {
  const route = useSettings((s) => s.route);
  const goBack = useSettings((s) => s.goBack);
  const canGoBack = useSettings((s) => s.back.length > 0);
  const hasTrack = usePlayer((s) => s.index >= 0);
  const open = usePlayer((s) => s.nowPlayingOpen);
  const tab = tabOf(route);
  useRadioNowPlaying();
  useEffect(() => startStats(), []);

  const key = `${route.page}:${"id" in route ? route.id : ""}`;
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-bg text-white">
      <ThemeLayer />
      <main className="relative min-h-0 flex-1 overflow-hidden pt-[env(safe-area-inset-top)]">
        <AnimatePresence mode="wait">
          <motion.div
            key={key}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-0 top-[env(safe-area-inset-top)]"
          >
            <Screen route={route} />
          </motion.div>
        </AnimatePresence>
        {!tab && canGoBack && (
          <button
            onClick={goBack}
            aria-label="Back"
            className="absolute left-3 top-[calc(env(safe-area-inset-top)+8px)] z-30 grid size-9 place-items-center rounded-full bg-black/50 backdrop-blur-md"
          >
            <ChevronLeft className="size-5" />
          </button>
        )}
      </main>
      <div className="relative z-30 bg-gradient-to-t from-bg via-bg to-bg/80 px-2 pb-[env(safe-area-inset-bottom)]">
        <UpdateBanner />
        {hasTrack && <MiniPlayer />}
        <TabBar active={tab} />
      </div>
      <AnimatePresence>{open && <FullPlayer />}</AnimatePresence>
      <Sheets />
      <Toasts />
      <TrackToasts />
      <YoutubeSignIn />
      <PlaylistEditor />
      <ShareDialog />
      <ContextMenu />
      <ConfirmDialog />
      <TasteSetup />
      <SaveSheet />
      <AccountDialog />
      <Welcome />
      <DiscordGate />
    </div>
  );
}
