use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const KEYS: [(Code, &str); 6] = [
    (Code::Space, "toggle"),
    (Code::ArrowRight, "next"),
    (Code::ArrowLeft, "prev"),
    (Code::ArrowUp, "louder"),
    (Code::ArrowDown, "quieter"),
    (Code::KeyM, "mute"),
];

fn shortcut(code: Code) -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), code)
}

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, key, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            if let Some((_, action)) = KEYS.iter().find(|(code, _)| shortcut(*code).id() == key.id()) {
                let _ = app.emit("hotkey", *action);
            }
        })
        .build()
}

pub fn set(app: &AppHandle, on: bool) {
    let keys = app.global_shortcut();
    let _ = keys.unregister_all();
    if on {
        for (code, _) in KEYS {
            let _ = keys.register(shortcut(code));
        }
    }
}

pub fn fit(w: &WebviewWindow) {
    if w.is_maximized().unwrap_or(false) || w.is_fullscreen().unwrap_or(false) || w.is_minimized().unwrap_or(false) {
        return;
    }
    let (Ok(Some(monitor)), Ok(pos), Ok(size)) = (w.current_monitor(), w.outer_position(), w.outer_size()) else { return };
    let area = monitor.work_area();
    let (ax, ay) = (area.position.x, area.position.y);
    let (aw, ah) = (area.size.width as i32, area.size.height as i32);
    let width = (size.width as i32).min(aw);
    let height = (size.height as i32).min(ah);
    let x = pos.x.clamp(ax, ax + aw - width);
    let y = pos.y.clamp(ay, ay + ah - height);
    if width != size.width as i32 || height != size.height as i32 {
        let _ = w.set_size(PhysicalSize::new(width as u32, height as u32));
    }
    if x != pos.x || y != pos.y {
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
}

pub fn fit_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        fit(&w);
    }
}
