# SMP Store – Tebex template

An original dark Minecraft webstore theme (not a copy of any existing store).

- `layout.html`, `index.html`, `category.html`, `package.html`: Twig templates for Tebex.
- `assets/css/style.css`: all styling. Rebrand by editing the `:root` variables.
- `preview/index.html`: standalone preview with mock data. Open it in a browser (it loads `../assets/css/style.css`).

The Twig variable names (`webstore`, `categories`, `package`, `basket`, `asset()`) were written from memory of
Tebex's theme conventions and are **not verified**. Check them against the Tebex theme docs and the
theme editor before uploading, and add basket/checkout templates as required.
