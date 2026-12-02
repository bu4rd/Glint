# Building Glint

## Requirements

- Windows 10/11 x64
- [Node.js](https://nodejs.org) 22 or newer
- [Rust](https://rustup.rs) (stable)
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **Desktop development with C++**, including a **Windows 10/11 SDK**

> No Windows SDK? `scripts/build.ps1` falls back to Rust's GNU toolchain if [MinGW-w64](https://www.mingw-w64.org) is installed.

## Run from source

```bash
npm install
npm run dev
```

`npm run dev` starts the UI dev server (Vite, port 5199) and the app with hot reload: UI changes apply instantly, Rust changes rebuild and restart the app.

`npm run dev:web` runs only the UI in a browser. Streaming and everything else that needs the Rust core is unavailable there, which is handy for working on layout.

## Build the installer

```bash
npm run build
```

The NSIS installer lands in `src-tauri/target/release/bundle/nsis/`.

Or with the helper script, which picks a working toolchain for you:

```powershell
./scripts/build.ps1
```

## Checks

```bash
npm run typecheck                 # TypeScript
cd src-tauri
cargo fmt --check                 # formatting
cargo clippy                      # lints
cargo test                        # unit tests (parsing, matching, ranking)
```

## Scripts

| Script | |
| --- | --- |
| `npm run dev` | the app with hot reload |
| `npm run dev:web` | the UI alone in a browser |
| `npm run build` | the installer |
| `npm run build:ui` | the UI and the YouTube worker bundle only |
| `npm run typecheck` | TypeScript checks |
