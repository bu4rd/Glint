import { Profile } from "./Profile";
import { fetchUser } from "../lib/account";
import { useQuery } from "../lib/sources";

export function UserPage({ handle }: { handle: string }) {
  const { data, error } = useQuery(`user:${handle}`, () => fetchUser(handle));
  if (error) return <p className="px-10 pt-28 text-sm text-white/45">{error}</p>;
  if (!data) return null;
  return <Profile user={data} />;
}
