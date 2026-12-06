export type BadgeId = "owner" | "team" | "developer" | "support" | "bugHunter" | "og" | "beta" | "gifter" | "contributor" | "premium" | "booster" | "verified";

export interface GlintUser {
  handle: string;
  name: string;
  avatar: string | null;
  bio: string;
  badges: BadgeId[];
  joined: string;
}

export interface Me extends GlintUser {
  email: string;
  admin: boolean;
}
