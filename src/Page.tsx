import { lazy, Suspense } from "react";
import type { Route } from "./lib/settings";

const AdminPage = lazy(() => import("./pages/Admin").then((m) => ({ default: m.AdminPage })));
const ArtistPage = lazy(() => import("./pages/Artist").then((m) => ({ default: m.ArtistPage })));
const ArtistReleasePage = lazy(() => import("./pages/Artist").then((m) => ({ default: m.ArtistReleasePage })));
const ArtistStudio = lazy(() => import("./pages/ArtistStudio").then((m) => ({ default: m.ArtistStudio })));
const Home = lazy(() => import("./pages/Home").then((m) => ({ default: m.Home })));
const Search = lazy(() => import("./pages/Search").then((m) => ({ default: m.Search })));
const Library = lazy(() => import("./pages/Library").then((m) => ({ default: m.Library })));
const Radio = lazy(() => import("./pages/Radio").then((m) => ({ default: m.Radio })));
const Discover = lazy(() => import("./pages/Discover").then((m) => ({ default: m.Discover })));
const Settings = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings })));
const Profile = lazy(() => import("./pages/Profile").then((m) => ({ default: m.Profile })));
const UserPage = lazy(() => import("./pages/User").then((m) => ({ default: m.UserPage })));
const Dj = lazy(() => import("./pages/Dj").then((m) => ({ default: m.Dj })));
const LikedPage = lazy(() => import("./pages/Collection").then((m) => ({ default: m.LikedPage })));
const LocalAlbumPage = lazy(() => import("./pages/Collection").then((m) => ({ default: m.LocalAlbumPage })));
const LocalPage = lazy(() => import("./pages/Collection").then((m) => ({ default: m.LocalPage })));
const PlaylistPage = lazy(() => import("./pages/Collection").then((m) => ({ default: m.PlaylistPage })));
const RecentPage = lazy(() => import("./pages/Collection").then((m) => ({ default: m.RecentPage })));
const RemoteItemPage = lazy(() => import("./pages/Collection").then((m) => ({ default: m.RemoteItemPage })));
const MixPage = lazy(() => import("./pages/Collection").then((m) => ({ default: m.MixPage })));

export function Page({ route }: { route: Route }) {
  return (
    <Suspense fallback={null}>
      <Routed route={route} />
    </Suspense>
  );
}

function Routed({ route }: { route: Route }) {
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
