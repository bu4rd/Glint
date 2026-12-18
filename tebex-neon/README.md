# Neon Store – Tebex template

An original dark navy and magenta Minecraft webstore theme with gradient category tiles, a basket bar,
a server-costs goal and a "Play" call to action. It uses generic placeholder branding ("Your Server").

- `layout.html`, `index.html`, `category.html`, `package.html`: Twig templates.
- `assets/css/style.css`: all styling; rebrand via the `:root` variables.
- `preview/index.html`: standalone mock-data preview (loads `../assets/css/style.css`).

Add your own logo, tile artwork and server IP/Discord links. The Twig variable names
(`webstore`, `categories`, `package`, `basket`, `asset()`) are written from memory of Tebex's
conventions and are **not verified**: check them in the Tebex theme editor before uploading.
