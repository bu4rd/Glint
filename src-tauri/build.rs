use std::hash::{BuildHasher, Hasher};

const COMMANDS: &[&str] = &[
    "app_autostart",
    "app_info",
    "app_open_data",
    "app_ready",
    "cache_clear",
    "cache_offline",
    "cache_open",
    "cache_set",
    "cache_stats",
    "discord_set_enabled",
    "discord_set_song",
    "discord_status",
    "dj_plan",
    "dj_voice",
    "export_save_png",
    "fetch_data_url",
    "gate_check",
    "gate_invite",
    "gate_start",
    "gate_status",
    "images_save",
    "import_clipboard",
    "import_file",
    "import_link",
    "library_import",
    "library_import_paths",
    "library_lyrics",
    "library_remove",
    "lyrics_genius",
    "share_create",
    "sources_page",
    "sources_prefetch",
    "sources_radio",
    "sources_search",
    "sources_song_version",
    "sources_track",
    "sources_warm",
    "sources_why",
    "store_load",
    "store_remove",
    "store_set",
    "thumbar_icons",
    "thumbar_state",
    "update_check",
    "update_install",
    "web_reply",
    "web_reply_bytes",
    "youtube_cancel",
    "youtube_sign_in",
    "youtube_sign_out",
    "youtube_quality",
    "youtube_status",
    "yt_interpreter",
];

fn seal_dj_key() {
    println!("cargo:rerun-if-env-changed=GEMINI_API_KEY");
    let key = std::env::var("GEMINI_API_KEY").unwrap_or_default();
    let random = std::collections::hash_map::RandomState::new();
    let mask: Vec<u8> = (0..key.len())
        .map(|i| {
            let mut h = random.build_hasher();
            h.write_usize(i);
            h.finish() as u8
        })
        .collect();
    let sealed: Vec<u8> = key.bytes().zip(&mask).map(|(b, m)| b ^ m).collect();
    let out = std::path::Path::new(&std::env::var("OUT_DIR").expect("OUT_DIR")).join("dj_key.rs");
    let n = key.len();
    std::fs::write(
        out,
        format!(
            "const MASK: [u8; {n}] = {mask:?};
const SEALED: [u8; {n}] = {sealed:?};
"
        ),
    )
    .expect("failed to write dj_key.rs");
}

fn main() {
    seal_dj_key();
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS))).expect("failed to run tauri-build");
}
