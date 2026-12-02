// Release builds are GUI apps: no console window behind Glint.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    glint_lib::run();
}
