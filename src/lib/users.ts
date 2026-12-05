export type BadgeId = "owner" | "team" | "developer" | "support" | "bugHunter" | "og" | "beta" | "gifter" | "verified";

export interface GlintUser {
  handle: string;
  name: string;
  avatar: string;
  bio: string;
  badges: BadgeId[];
}

export const USERS: GlintUser[] = [
  {
    handle: "bytezlol",
    name: "bytezlol",
    avatar: "/users/bytezlol.jpg",
    bio: "Made Glint.",
    badges: ["verified", "owner", "team"],
  },
];

export const userOf = (handle: string) => USERS.find((u) => u.handle === handle);

export function findUsers(query: string): GlintUser[] {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  if (!q) return [];
  return USERS.filter((u) => u.handle.includes(q) || u.name.toLowerCase().includes(q));
}
