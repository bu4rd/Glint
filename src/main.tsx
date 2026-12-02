import { installBridge } from "./platform/tauri";

void installBridge().then(() => import("./boot"));
