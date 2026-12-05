import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useSettings } from "./settings";
import type { GlintUser, Me } from "./users";

export const API = "https://useglint.lol";

interface AccountState {
  token: string | null;
  me: Me | null;
}

export const useAccount = create<AccountState>()(persist<AccountState>(() => ({ token: null, me: null }), { name: "glint-account" }));

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAccount.getState().token;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const res = await fetch(API + path, { ...init, headers }).catch(() => {
    throw new Error("Can't reach Glint right now. Check your connection.");
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token && !path.startsWith("/auth/")) signedOut();
  if (!res.ok) throw new ApiError(data.error ?? "Something went wrong. Try again.", data.code);
  return data as T;
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

function signedIn(me: Me, token = useAccount.getState().token) {
  useAccount.setState({ token, me });
  useSettings.getState().set({ profileName: me.name, profileAvatar: me.avatar });
}

function signedOut() {
  useAccount.setState({ token: null, me: null });
}

export async function register(input: { email: string; handle: string; name: string; password: string }): Promise<string | null> {
  const r = await call<{ token: string; user: Me } | { pending: true; email: string }>("/auth/register", json("POST", input));
  if ("pending" in r) return r.email;
  signedIn(r.user, r.token);
  return null;
}

export const resendConfirm = (login: string) => call("/auth/resend", json("POST", { login }));

export const forgotPassword = (login: string) => call("/auth/forgot", json("POST", { login }));

export async function login(login: string, password: string) {
  const { token, user } = await call<{ token: string; user: Me }>("/auth/login", json("POST", { login, password }));
  signedIn(user, token);
}

export async function logout() {
  await call("/auth/logout", json("POST", {})).catch(() => {});
  signedOut();
}

export async function refreshMe() {
  if (!useAccount.getState().token) return;
  signedIn(await call<Me>("/me"));
}

export async function updateMe(patch: Partial<Pick<Me, "handle" | "name" | "bio">>) {
  signedIn(await call<Me>("/me", json("PATCH", patch)));
}

export async function uploadAvatar(file: File) {
  const form = new FormData();
  form.append("avatar", file);
  signedIn(await call<Me>("/me/avatar", { method: "POST", body: form }));
}

export async function removeAvatar() {
  signedIn(await call<Me>("/me/avatar", { method: "DELETE" }));
}

export async function changePassword(current: string, next: string) {
  const { token } = await call<{ token: string }>("/me/password", json("PUT", { current, next }));
  useAccount.setState({ token });
}

export async function deleteAccount(password: string) {
  await call("/me", json("DELETE", { password }));
  signedOut();
}

export const fetchUser = (handle: string) => call<GlintUser>(`/users/${encodeURIComponent(handle)}`);
export const searchUsers = (q: string) => call<GlintUser[]>(`/users?q=${encodeURIComponent(q.replace(/^@/, ""))}`);

export function chooseImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function initAccount() {
  void refreshMe().catch(() => {});
}

export const report = (path: string, method: "POST" | "PUT", body: unknown) =>
  useAccount.getState().token ? call(path, json(method, body)).catch(() => {}) : Promise.resolve();

export const adminPanel = () => call<{ url: string }>("/admin/ticket", json("POST", {})).then((r) => r.url);
