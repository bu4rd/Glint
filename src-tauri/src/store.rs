use crate::paths;
use crate::youtube::auth::{protect, unprotect};
use base64::{engine::general_purpose::STANDARD, Engine};
use parking_lot::Mutex;
use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::Duration;

static DATA: LazyLock<Mutex<HashMap<String, String>>> =
    LazyLock::new(|| Mutex::new(std::fs::read_to_string(paths::data("glint-state.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).map(open).unwrap_or_default()));
static DIRTY: LazyLock<Mutex<Option<tauri::async_runtime::JoinHandle<()>>>> = LazyLock::new(Default::default);

const SECRET: &str = "glint-account";
const SEALED: &str = "sealed:";

fn open(mut map: HashMap<String, String>) -> HashMap<String, String> {
    let plain = map.get(SECRET).and_then(|v| v.strip_prefix(SEALED)).map(|v| {
        STANDARD.decode(v).ok().and_then(|b| unprotect(&b)).and_then(|p| String::from_utf8(p).ok())
    });
    match plain {
        Some(Some(v)) => {
            map.insert(SECRET.to_owned(), v);
        }
        Some(None) => {
            map.remove(SECRET);
        }
        None => {}
    }
    map
}

fn seal(mut map: HashMap<String, String>) -> HashMap<String, String> {
    if let Some(v) = map.get_mut(SECRET) {
        match protect(v.as_bytes()) {
            Some(b) => *v = format!("{SEALED}{}", STANDARD.encode(b)),
            None => {
                map.remove(SECRET);
            }
        }
    }
    map
}

fn valid(key: &str) -> bool {
    key.starts_with("glint") && key.len() < 100
}

pub fn flush() {
    let json = serde_json::to_vec(&seal(DATA.lock().clone())).unwrap_or_default();
    let file = paths::data("glint-state.json");
    let tmp = file.with_extension("json.tmp");
    if std::fs::write(&tmp, json).and_then(|_| std::fs::rename(&tmp, &file)).is_err() {
        log::error!("saving state failed");
    }
}

fn schedule() {
    let task = tauri::async_runtime::spawn(async {
        tokio::time::sleep(Duration::from_millis(400)).await;
        flush();
    });
    if let Some(old) = DIRTY.lock().replace(task) {
        old.abort();
    }
}

pub fn load() -> HashMap<String, String> {
    DATA.lock().clone()
}

pub fn set(key: &str, value: String) {
    if valid(key) && value.len() < 50_000_000 {
        DATA.lock().insert(key.to_owned(), value);
        schedule();
    }
}

pub fn remove(key: &str) {
    if valid(key) {
        DATA.lock().remove(key);
        schedule();
    }
}
