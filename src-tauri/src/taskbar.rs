//! Windows taskbar thumbnail buttons under Glint's preview: Like, Previous, Play/Pause, Next.
//! Icons are drawn by the UI (PNG) and turned into Windows icons here; clicks come back as
//! `WM_COMMAND` messages on the window and go to the UI as `thumbar:action`.

use parking_lot::Mutex;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::LazyLock;

#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub playing: bool,
    pub can_like: bool,
    pub liked: bool,
}

struct Inner {
    icons: HashMap<String, Vec<u8>>,
    state: State,
    added: bool,
    ready: bool,
}

static INNER: LazyLock<Mutex<Inner>> = LazyLock::new(|| Mutex::new(Inner { icons: HashMap::new(), state: State::default(), added: false, ready: false }));

/// The UI's icons: name → PNG data URL.
pub fn set_icons(window: &tauri::WebviewWindow, icons: HashMap<String, String>) {
    use base64::Engine;
    {
        let mut inner = INNER.lock();
        for (k, v) in icons {
            if let Some(b64) = v.strip_prefix("data:image/png;base64,").filter(|b| b.len() < 20_000) {
                if let Ok(png) = base64::engine::general_purpose::STANDARD.decode(b64) {
                    inner.icons.insert(k, png);
                }
            }
        }
    }
    apply(window);
}

pub fn set_state(window: &tauri::WebviewWindow, state: State) {
    INNER.lock().state = state;
    apply(window);
}

/// Windows only takes thumbnail buttons once the window's taskbar button exists: wait a moment
/// after the window is first shown.
pub fn mark_shown(window: &tauri::WebviewWindow) {
    let w = window.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(800)).await;
        INNER.lock().ready = true;
        apply(&w);
    });
}

#[cfg(windows)]
pub fn apply(window: &tauri::WebviewWindow) {
    let w = window.clone();
    let _ = window.run_on_main_thread(move || unsafe { win::apply(&w) });
}

#[cfg(not(windows))]
pub fn apply(_window: &tauri::WebviewWindow) {}

#[cfg(windows)]
mod win {
    use super::INNER;
    use std::sync::OnceLock;
    use tauri::Emitter;
    use tauri::Manager;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Shell::{
        DefSubclassProc, ITaskbarList3, SetWindowSubclass, TaskbarList, THBF_DISABLED, THBF_ENABLED, THUMBBUTTON, THUMBBUTTONMASK,
    };
    use windows::Win32::UI::WindowsAndMessaging::{CreateIconFromResourceEx, HICON, LR_DEFAULTCOLOR, WM_COMMAND};

    /// THBN_CLICKED: a thumbnail button was clicked (high word of WM_COMMAND's wParam)
    const THBN_CLICKED: u32 = 0x1800;

    thread_local! {
        // COM objects stay on the UI thread that made them
        static TASKBAR: std::cell::RefCell<Option<ITaskbarList3>> = const { std::cell::RefCell::new(None) };
    }
    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
    const ACTIONS: [&str; 4] = ["like", "prev", "toggle", "next"];

    fn icon(png: &[u8]) -> Option<HICON> {
        unsafe { CreateIconFromResourceEx(png, true, 0x0003_0000, 32, 32, LR_DEFAULTCOLOR).ok() }
    }

    fn tooltip(text: &str) -> [u16; 260] {
        let mut out = [0u16; 260];
        for (i, c) in text.encode_utf16().take(259).enumerate() {
            out[i] = c;
        }
        out
    }

    unsafe extern "system" fn subclass(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
        if msg == WM_COMMAND && ((wparam.0 >> 16) & 0xffff) as u32 == THBN_CLICKED {
            let button = wparam.0 & 0xffff;
            if let (Some(app), Some(action)) = (APP.get(), ACTIONS.get(button)) {
                let _ = app.emit("thumbar:action", *action);
            }
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    pub unsafe fn apply(window: &tauri::WebviewWindow) {
        let mut inner = INNER.lock();
        if !inner.ready || !inner.icons.contains_key("play") {
            return;
        }
        let Ok(raw) = window.hwnd() else { return };
        let hwnd = HWND(raw.0 as _);
        let Some(taskbar) = TASKBAR.with_borrow_mut(|slot| {
            if slot.is_none() {
                let t: ITaskbarList3 = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER).ok()?;
                t.HrInit().ok()?;
                *slot = Some(t);
            }
            slot.clone()
        }) else {
            return;
        };
        let s = inner.state;
        let specs: [(&str, &str, bool); 4] = [
            (if s.liked { "hearted" } else { "heart" }, if s.liked { "Remove from Liked songs" } else { "Save to Liked songs" }, s.can_like),
            ("prev", "Previous", true),
            (if s.playing { "pause" } else { "play" }, if s.playing { "Pause" } else { "Play" }, true),
            ("next", "Next", true),
        ];
        let buttons: Vec<THUMBBUTTON> = specs
            .iter()
            .enumerate()
            .map(|(i, (name, tip, enabled))| THUMBBUTTON {
                // icon | tooltip | flags
                dwMask: THUMBBUTTONMASK(0x2 | 0x4 | 0x8),
                iId: i as u32,
                hIcon: inner.icons.get(*name).and_then(|p| icon(p)).unwrap_or_default(),
                szTip: tooltip(tip),
                dwFlags: if *enabled { THBF_ENABLED } else { THBF_DISABLED },
                ..Default::default()
            })
            .collect();
        let result = if inner.added { taskbar.ThumbBarUpdateButtons(hwnd, &buttons) } else { taskbar.ThumbBarAddButtons(hwnd, &buttons) };
        if result.is_ok() && !inner.added {
            inner.added = true;
            let _ = APP.set(window.app_handle().clone());
            let _ = SetWindowSubclass(hwnd, Some(subclass), 0x6c69, 0);
        }
    }
}
