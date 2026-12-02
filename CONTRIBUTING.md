# Contributing to Glint

Thanks for helping! Bug reports, ideas and pull requests are all welcome.

## Reporting a bug

Open an [issue](https://github.com/bytezlol/Glint/issues/new/choose) with:
- what you did, what you expected and what happened instead,
- the song or link involved (if it's about playback or lyrics),
- your Glint version (Settings → About) and Windows version.

## Development setup

See [docs/Building.md](docs/Building.md). In short: `npm install`, then `npm run dev`.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Keep each pull request about one thing.
3. Before you push, make sure these pass:
   ```bash
   npm run typecheck
   cd src-tauri && cargo fmt --check && cargo clippy && cargo test
   ```
4. Describe what changed and why, with a screenshot for anything visible.

## Code style

- **Rust**: `cargo fmt` (see `src-tauri/rustfmt.toml`), no `unwrap()` on anything that comes from the network or disk.
- **TypeScript**: strict mode, functional React components, state in the stores under `src/lib/`.
- Comments explain *why*, in plain words. Names say *what*.
- The UI talks to the core only through `window.glint` (`src/platform/tauri.ts`).

## Commit messages

Short and in the imperative, with a scope when it helps: `fix(lyrics): line up music videos with long intros`.
