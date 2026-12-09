// Builds the website and packs it into glint-web.zip, ready to deploy on Vercel.
//   npm run pack:web
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "glint-web");
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: "inherit" });

run("npm run build:web");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, "dist-web"), join(out, "public"), { recursive: true });
cpSync(join(root, "web", "api"), join(out, "api"), { recursive: true });
for (const f of ["Cargo.toml", "vercel.json", "README.md"]) cpSync(join(root, "web", f), join(out, f));
mkdirSync(join(out, "glint-core"));
cpSync(join(root, "glint-core", "Cargo.toml"), join(out, "glint-core", "Cargo.toml"));
cpSync(join(root, "glint-core", "src"), join(out, "glint-core", "src"), { recursive: true });
writeFileSync(join(out, ".gitignore"), "target/\n.vercel/\n");

// Lock the Rust dependencies so Vercel builds the same versions that were checked here.
run("cargo generate-lockfile", out);
if (!existsSync(join(out, "Cargo.lock"))) throw new Error("Cargo.lock was not created");
rmSync(join(out, "target"), { recursive: true, force: true });

rmSync(join(root, "glint-web.zip"), { force: true });
run("zip -qr ../glint-web.zip .", out);
console.log("\nWrote glint-web.zip");
