use serde_json::json;
use tauri::{AppHandle, Emitter};

pub fn open(app: &AppHandle, id: &str, play: bool) {
    if !id.is_empty() && id.len() <= 16 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        let _ = app.emit("glint:share", json!({ "id": id, "play": play }));
    }
}
