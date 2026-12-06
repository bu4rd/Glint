#[cfg(any(target_os = "linux", target_os = "macos"))]
mod native;

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn main() {
    native::run();
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
fn main() {
    eprintln!("The GPUI build of Glint runs on Linux and macOS. On Windows, use the Tauri app in src-tauri.");
}
