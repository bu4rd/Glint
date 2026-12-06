import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const [root, build, native] = process.argv.slice(2);

const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));

const files = Object.fromEntries(walk(root).map((file) => ["/" + relative(root, file).replaceAll("\\", "/"), readFileSync(file).toString("base64")]));

writeFileSync("ui.json", JSON.stringify({ build, files }));
writeFileSync("live.json", JSON.stringify({ build, native }));
console.log(`bundled ${Object.keys(files).length} files for ${build}`);
