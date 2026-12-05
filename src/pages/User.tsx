import { Profile } from "./Profile";
import { userOf } from "../lib/users";

export function UserPage({ handle }: { handle: string }) {
  const user = userOf(handle);
  if (!user) return <p className="px-10 pt-28 text-sm text-white/45">This user doesn't exist.</p>;
  return <Profile user={user} />;
}
