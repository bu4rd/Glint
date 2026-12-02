/**
 * Entry point. Connects to Glint's Rust core and loads your saved state before the app starts.
 */
import { installBridge } from "./platform/tauri";

void installBridge().then(() => import("./boot"));
