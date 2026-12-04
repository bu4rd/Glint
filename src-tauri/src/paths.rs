use std::path::PathBuf;
use std::sync::OnceLock;

pub const PREVIEW: bool = option_env!("GLINT_PREVIEW").is_some();

static DATA: OnceLock<PathBuf> = OnceLock::new();

pub fn data_dir() -> &'static PathBuf {
    DATA.get_or_init(|| {
        let base = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .unwrap_or_else(|| PathBuf::from("."));
        let dir = base.join(if PREVIEW { "glint-preview" } else { "glint" });
        let _ = std::fs::create_dir_all(&dir);
        dir
    })
}

pub fn data(name: &str) -> PathBuf {
    data_dir().join(name)
}
