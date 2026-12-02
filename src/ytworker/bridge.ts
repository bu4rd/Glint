/** Calls into Glint's Rust core from the hidden youtube.com page. */
interface TauriInternals {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

export function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  if (!internals) return Promise.reject(new Error("Glint is not connected"));
  return internals.invoke<T>(cmd, args);
}
