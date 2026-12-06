import { AnimatePresence, motion } from "framer-motion";
import { PANEL_PAGES } from "./components/PlayerBar";
import { useEffect } from "react";
import { modKey } from "./platform/os";
import { TitleBar } from "./components/TitleBar";
import { ThemeLayer } from "./components/ThemeLayer";
import { Sidebar } from "./components/Sidebar";
import { NowPanel } from "./components/NowPanel";
import { AccountDialog } from "./components/AccountDialog";
import { AdminPage } from "./pages/Admin";
import { ArtistPage, ArtistReleasePage } from "./pages/Artist";
import { ArtistStudio } from "./pages/ArtistStudio";
import { Toasts } from "./components/ImportToast";
import { TrackToasts } from "./components/TrackToasts";
import { YoutubeSignIn } from "./components/YoutubeSignIn";
import { PlaylistEditor } from "./components/PlaylistEditor";
import { ShareDialog } from "./components/ShareDialog";
import { ContextMenu } from "./components/ContextMenu";
import { Tooltips } from "./components/Tooltips";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ImportDialog } from "./components/Import";
import { UpdateDialog } from "./components/UpdateDialog";
import { PlayerBar } from "./components/PlayerBar";
import { NowPlaying } from "./components/NowPlaying";
import { Welcome } from "./components/Welcome";
import { TasteSetup } from "./components/TasteSetup";
import { SaveSheet } from "./components/SaveSheet";
import { DiscordGate } from "./components/DiscordGate";
import { Home } from "./pages/Home";
import { Search } from "./pages/Search";
import { Library } from "./pages/Library";
import { Radio } from "./pages/Radio";
import { Discover } from "./pages/Discover";
import { Settings } from "./pages/Settings";
import { Profile } from "./pages/Profile";
import { UserPage } from "./pages/User";
import { Dj } from "./pages/Dj";
import { LikedPage, LocalAlbumPage, LocalPage, PlaylistPage, RecentPage, RemoteItemPage, MixPage } from "./pages/Collection";
import { useSettings, type Route } from "./lib/settings";
import { next, prev, seek, getTime, toggle, usePlayer, setVolume, toggleMute, setNowPlayingOpen } from "./lib/player";
import { useRadioNowPlaying } from "./lib/radio";
import { startStats } from "./lib/stats";

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case "item":
      return <RemoteItemPage id={route.id} initial={route.ref} />;
    case "album":
      return <LocalAlbumPage id={route.id} />;
    case "playlist":
      return <PlaylistPage id={route.id} />;
    case "mix":
      return <MixPage id={route.id} />;
    case "user":
      return <UserPage handle={route.id} />;
    case "search":
      return <Search />;
    case "dj":
      return <Dj />;
    case "library":
      return <Library />;
    case "liked":
      return <LikedPage />;
    case "recent":
      return <RecentPage />;
    case "local":
      return <LocalPage />;
    case "discover":
      return <Discover />;
    case "radio":
      return <Radio />;
    case "settings":
      return <Settings />;
    case "profile":
      return <Profile />;
    case "admin":
      return <AdminPage />;
    case "artist-studio":
      return <ArtistStudio />;
    case "artist":
      return <ArtistPage handle={route.id} />;
    case "artist-release":
      return <ArtistReleasePage id={route.id} />;
    default:
      return <Home />;
  }
}

export default function App() {
  const route = useSettings((s) => s.route);
  const hasTrack = usePlayer((s) => s.index >= 0);
  const nowPanel = useSettings((s) => s.nowPanel);
  const sidebar = useSettings((s) => s.sidebar);
  useRadioNowPlaying();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.key === "F11") {
        e.preventDefault();
        return void window.glint?.fullscreen();
      }
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.altKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        toggle();
      } else if (e.key === "ArrowRight" && modKey(e)) next();
      else if (e.key === "ArrowLeft" && modKey(e)) prev();
      else if (e.key === "ArrowRight") seek(getTime() + 5);
      else if (e.key === "ArrowLeft") seek(getTime() - 5);
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const step = e.shiftKey ? 0.01 : modKey(e) ? useSettings.getState().volumeStep * 2 : useSettings.getState().volumeStep;
        setVolume(usePlayer.getState().volume + (e.key === "ArrowUp" ? step : -step));
      } else if (e.key.toLowerCase() === "m" && !modKey(e)) toggleMute();
      else if (e.key.toLowerCase() === "q" && !modKey(e)) window.dispatchEvent(new Event("glint-toggle-queue"));
      else if (e.key.toLowerCase() === "f" && !modKey(e)) setNowPlayingOpen(!usePlayer.getState().nowPlayingOpen);
    };
    const onMenu = (e: MouseEvent) => !(e.target as HTMLElement).closest?.("input, textarea, [contenteditable=true]") && e.preventDefault();
    window.addEventListener("keydown", onKey);
    window.addEventListener("contextmenu", onMenu);
    const stopStats = startStats();
    const stopKeys = window.glint?.hotkeys.onKey((action) => {
      const step = useSettings.getState().volumeStep;
      if (action === "toggle") toggle();
      else if (action === "next") next();
      else if (action === "prev") prev();
      else if (action === "mute") toggleMute();
      else setVolume(usePlayer.getState().volume + (action === "louder" ? step : -step));
    });
    window.glint?.hotkeys.set(useSettings.getState().hotkeys);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("contextmenu", onMenu);
      stopStats();
      stopKeys?.();
    };
  }, []);

  const key = `${route.page}:${"id" in route ? route.id : ""}`;
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-bg">
      <ThemeLayer />
      {route.page !== "home" && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(60%_100%_at_50%_0%,rgba(255,255,255,0.045),transparent)]" />
      )}
      <div className={route.page === "home" ? "absolute inset-x-0 top-0 z-40" : "relative z-40"}>
        <TitleBar />
      </div>
      <div className="flex min-h-0 flex-1">
        {sidebar && (
          <div className={route.page === "home" ? "flex pt-16" : "flex"}>
            <Sidebar />
          </div>
        )}
        <main className="relative min-w-0 flex-1 overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={key}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="absolute inset-0"
            >
              <Page route={route} />
            </motion.div>
          </AnimatePresence>
        </main>
        {hasTrack && nowPanel && PANEL_PAGES.includes(route.page) && <NowPanel />}
      </div>
      {hasTrack && <PlayerBar />}
      <Toasts />
      <TrackToasts />
      <YoutubeSignIn />
      <PlaylistEditor />
      <ShareDialog />
      <ContextMenu />
      <Tooltips />
      <ConfirmDialog />
      <ImportDialog />
      <UpdateDialog />
      <NowPlaying />
      <TasteSetup />
      <SaveSheet />
      <AccountDialog />
      <Welcome />
      <DiscordGate />
    </div>
  );
}
