//! Where Glint keeps its data: `%APPDATA%\glint` (the same folder earlier versions used, so the
//! library, history, playlists and downloaded songs carry over).

use std::path::PathBuf;
use std::sync::OnceLock;

static DATA: OnceLock<PathBuf> = OnceLock::new();

/// The data folder, created on first use.
pub fn data_dir() -> &'static PathBuf {
    DATA.get_or_init(|| {
        let base = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .unwrap_or_else(|| PathBuf::from("."));
        let dir = base.join("glint");
        let _ = std::fs::create_dir_all(&dir);
        dir
    })
}

/// A path inside the data folder.
pub fn data(name: &str) -> PathBuf {
    data_dir().join(name)
}
