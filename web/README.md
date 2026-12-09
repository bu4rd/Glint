# Glint on Vercel

This folder is the whole website. No database, no environment variables.

- `public/`: the Glint app (React), already built.
- `api/glint.rs`: the backend, written in **Rust** on top of `glint-core` (the same code the desktop app uses). It answers `/api/search`, `/api/page`, `/api/radio`, `/api/track`, `/api/version` and `/api/stream`.
- `vercel.json`: tells Vercel to serve `public/` and to build `api/glint.rs` with its built-in Rust runtime.

## Deploy

Vercel's dashboard can't take a zip directly, so unzip it first, then use either way:

**With the CLI** (from inside the unzipped folder):

```bash
npm i -g vercel
vercel --prod
```

When it asks, accept the defaults. Don't set a framework, build command or output directory: `vercel.json` already has them.

**With Git:** push the unzipped folder to a new GitHub repository, then in Vercel choose **Add New → Project**, pick the repository and press **Deploy**.

The first deploy takes a few minutes because Vercel compiles the Rust function.

## Things to know

- Your library, playlists, likes and settings are kept in the visitor's own browser (localStorage). Nothing is stored on the server.
- Streaming goes through the Rust function from Vercel's servers. YouTube sometimes refuses requests from data-centre addresses; when that happens a song fails with an error and SoundCloud keeps working.
- Desktop-only features (offline cache, Discord, global shortcuts, auto-update, importing playlists, the DJ) are hidden or switched off on the website.
