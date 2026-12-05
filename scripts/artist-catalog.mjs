import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseFile } from "music-metadata";

const dir = resolve(process.env.GLINT_ARTIST_DATA || "artist-data");
const accountUrl = new URL(process.env.GLINT_ACCOUNT_API || "https://useglint.lol");
const port = Number(process.env.GLINT_ARTIST_PORT || 5336);
const MAX_AUDIO = 80 * 1024 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;
const STAGED_LIMIT = 500 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const LISTEN_DAYS = 30;
const permissions = new Set(["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost", "http://localhost:5199", "http://127.0.0.1:5199"]);
for (const origin of (process.env.GLINT_ARTIST_ORIGINS || "").split(",").filter(Boolean)) permissions.add(origin);

await mkdir(join(dir, "media"), { recursive: true });
const db = new DatabaseSync(join(dir, "catalog.sqlite"));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS assets (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, mime TEXT NOT NULL,
    bytes INTEGER NOT NULL, duration REAL, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE, handle TEXT NOT NULL, name TEXT NOT NULL,
    bio TEXT NOT NULL, proof TEXT NOT NULL, status TEXT NOT NULL, reason TEXT,
    avatar TEXT REFERENCES assets(id), submitted INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS active_handle ON applications(handle) WHERE status <> 'rejected';
  CREATE TABLE IF NOT EXISTS releases (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL,
    cover TEXT REFERENCES assets(id), published INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tracks (
    release TEXT NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, title TEXT NOT NULL, asset TEXT NOT NULL UNIQUE REFERENCES assets(id),
    PRIMARY KEY (release, position)
  );
  CREATE TABLE IF NOT EXISTS track_listens (
    asset TEXT NOT NULL REFERENCES tracks(asset) ON DELETE CASCADE,
    day INTEGER NOT NULL, listener TEXT NOT NULL,
    PRIMARY KEY (asset, day, listener)
  );
`);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const invalid = (message) => new HttpError(400, message);
const missing = () => new HttpError(404, "This artist or release wasn't found.");
const mediaFile = (id) => join(dir, "media", id);
const mediaUrl = (id) => id ? `/artist-catalog/media/${id}` : null;
const appFor = db.prepare("SELECT * FROM applications WHERE owner = ?");
const released = db.prepare("SELECT * FROM releases WHERE id = ?");
const releasesFor = db.prepare("SELECT * FROM releases WHERE owner = ? ORDER BY published DESC");
const approved = db.prepare("SELECT * FROM applications WHERE handle = ? AND status = 'approved'");
const getAsset = db.prepare("SELECT * FROM assets WHERE id = ?");
const linked = db.prepare(`SELECT EXISTS (SELECT 1 FROM tracks WHERE asset = ?1)
  OR EXISTS (SELECT 1 FROM releases WHERE cover = ?1)
  OR EXISTS (SELECT 1 FROM applications WHERE avatar = ?1 AND status = 'approved') AS public`);
const activeUploads = new Set();
const today = () => Math.floor(Date.now() / DAY_MS);
const topTracks = db.prepare(`
  SELECT t.asset FROM tracks t
  JOIN releases r ON r.id = t.release
  LEFT JOIN track_listens l ON l.asset = t.asset AND l.day >= ?
  WHERE r.owner = ?
  GROUP BY t.asset
  ORDER BY COUNT(l.listener) DESC, r.published DESC, r.id, t.position
  LIMIT 10
`);

function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

async function fetchAccount(path, headers) {
  try {
    return await fetch(new URL(path, accountUrl), { headers, redirect: "error", signal: AbortSignal.timeout(8000) });
  } catch {
    throw new HttpError(503, "Glint accounts are unavailable.");
  }
}

function accountId(account) {
  const id = account?.id;
  if (typeof id === "string" && id.trim() || Number.isSafeInteger(id)) return String(id);
  throw new HttpError(503, "The account service must provide a stable account ID.");
}

async function actor(req) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) throw new HttpError(401, "Sign in to your Glint account first.");
  const response = await fetchAccount("/me", { authorization });
  if (response.status === 401 || response.status === 403) throw new HttpError(401, "Sign in to your Glint account again.");
  if (!response.ok) throw new HttpError(503, "Glint sign-in is unavailable.");
  const me = await response.json();
  return { id: accountId(me), admin: me.admin === true };
}

function requireArtist(user) {
  const application = appFor.get(user.id);
  if (application?.status !== "approved") throw new HttpError(403, "Your artist application must be approved first.");
  return application;
}

function requireAdmin(user) {
  if (!user.admin) throw new HttpError(403, "Only Glint admins can review applications.");
}

function field(value, name, max, required = true) {
  if (typeof value !== "string" || value.length > max || (required && !value.trim()) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    throw invalid(`${name} must be ${required ? "1 to" : "at most"} ${max} characters.`);
  }
  return value.trim();
}

async function body(req) {
  let size = 0;
  const parts = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 32_768) throw new HttpError(413, "This request is too large.");
    parts.push(chunk);
  }
  try {
    const input = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
    return input;
  } catch {
    throw invalid("Invalid request.");
  }
}

function applicationView(a) {
  return a ? { id: a.id, handle: a.handle, name: a.name, bio: a.bio, proof: a.proof, status: a.status, reason: a.reason } : null;
}

function artistView(a) {
  return { handle: a.handle, name: a.name, bio: a.bio, avatar: mediaUrl(a.avatar) };
}

function releaseView(r) {
  const tracks = db.prepare(`SELECT tracks.title, position, asset, duration FROM tracks JOIN assets ON assets.id = tracks.asset
    WHERE release = ? ORDER BY position`).all(r.id);
  return { id: r.id, title: r.title, kind: r.kind, cover: mediaUrl(r.cover), publishedAt: r.published,
    tracks: tracks.map((t) => ({ id: t.asset, title: t.title, number: t.position, duration: t.duration, src: mediaUrl(t.asset) })) };
}

function catalogProfile(application) {
  if (application?.status !== "approved") return { artist: null, releases: [] };
  return { artist: artistView(application), releases: releasesFor.all(application.owner).map(releaseView) };
}

async function apply(req, user) {
  const input = await body(req);
  const handle = field(input.handle, "Artist handle", 32).toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(handle)) throw invalid("Use 3–32 letters, numbers, hyphens or underscores for the handle.");
  const name = field(input.name, "Artist name", 80);
  const bio = field(input.bio, "Bio", 600, false);
  const proof = field(input.proof, "Music link", 500);
  let url;
  try { url = new URL(proof); } catch { throw invalid("Enter a public music link."); }
  if (url.protocol !== "https:" || url.username || url.password) throw invalid("Use an HTTPS music link.");
  return transaction(() => {
    const existing = appFor.get(user.id);
    if (existing && existing.status !== "rejected") throw new HttpError(409, "You already have an artist application.");
    if (db.prepare("SELECT 1 FROM applications WHERE handle = ? AND status <> 'rejected'").get(handle)) throw new HttpError(409, "That artist handle is taken.");
    db.prepare(`INSERT INTO applications (id, owner, handle, name, bio, proof, status, submitted) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
      ON CONFLICT(owner) DO UPDATE SET id=excluded.id, handle=excluded.handle, name=excluded.name, bio=excluded.bio,
      proof=excluded.proof, status='pending', reason=NULL, submitted=excluded.submitted`).run(randomUUID(), user.id, handle, name, bio, url.href, Date.now());
    return applicationView(appFor.get(user.id));
  });
}

async function review(req, user, id) {
  requireAdmin(user);
  const { status, reason } = await body(req);
  if (status !== "approved" && status !== "rejected") throw invalid("Choose approve or reject.");
  const note = status === "rejected" ? field(reason, "Reason", 400) : null;
  const a = db.prepare("SELECT * FROM applications WHERE id = ?").get(id);
  if (!a || a.status !== "pending") throw new HttpError(409, "This application has already been reviewed.");
  if (a.owner === user.id) throw new HttpError(403, "You can't review your own application.");
  db.prepare("UPDATE applications SET status = ?, reason = ? WHERE id = ?").run(status, note, id);
  return applicationView(appFor.get(a.owner));
}

function ownedAsset(id, user, kind) {
  if (typeof id !== "string") throw invalid("Choose a file first.");
  const asset = getAsset.get(id);
  if (asset?.owner !== user.id || asset?.kind !== kind) throw invalid("That upload is no longer available.");
  return asset;
}

async function editProfile(req, user) {
  const { name, bio, avatar } = await body(req);
  requireArtist(user);
  const nameValue = field(name, "Artist name", 80);
  const bioValue = field(bio, "Bio", 600, false);
  const avatarValue = avatar === undefined ? appFor.get(user.id).avatar : avatar === null ? null : ownedAsset(avatar, user, "image").id;
  db.prepare("UPDATE applications SET name = ?, bio = ?, avatar = ? WHERE owner = ?").run(nameValue, bioValue, avatarValue, user.id);
  return artistView(appFor.get(user.id));
}

const AUDIO = new Set(["audio/mpeg", "audio/wav", "audio/wave", "audio/x-wav", "audio/flac", "audio/x-flac", "audio/ogg", "audio/opus", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/webm"]);

async function inspectFile(path, kind, mime) {
  if (kind === "audio") {
    const meta = await parseFile(path, { duration: true, skipCovers: true }).catch(() => null);
    if (!meta?.format.duration || !Number.isFinite(meta.format.duration) || meta.format.duration > 86_400 || !meta.format.numberOfChannels) {
      throw invalid("Choose a readable audio file.");
    }
    return meta.format.duration;
  }
  const file = await open(path, "r");
  const header = Buffer.alloc(12);
  try { await file.read(header); } finally { await file.close(); }
  const png = header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpg = header[0] === 255 && header[1] === 216 && header[2] === 255;
  const webp = header.toString("ascii", 0, 4) === "RIFF" && header.toString("ascii", 8, 12) === "WEBP";
  if (!(mime === "image/png" && png || mime === "image/jpeg" && jpg || mime === "image/webp" && webp)) throw invalid("Choose a PNG, JPEG or WebP image.");
  return null;
}

async function upload(req, user, kind) {
  requireArtist(user);
  const mime = req.headers["content-type"]?.split(";")[0];
  if (kind === "audio" ? !AUDIO.has(mime) : kind !== "image" || !["image/png", "image/jpeg", "image/webp"].includes(mime)) {
    throw invalid("This file type isn't supported.");
  }
  const limit = kind === "audio" ? MAX_AUDIO : MAX_IMAGE;
  if (Number(req.headers["content-length"]) > limit) throw new HttpError(413, "This file is too large.");
  if (activeUploads.has(user.id)) throw new HttpError(409, "Wait for your current upload to finish.");
  const current = db.prepare(`SELECT COALESCE(SUM(bytes), 0) AS size FROM assets WHERE owner = ?
    AND NOT EXISTS (SELECT 1 FROM tracks WHERE asset = assets.id)
    AND NOT EXISTS (SELECT 1 FROM releases WHERE cover = assets.id)
    AND NOT EXISTS (SELECT 1 FROM applications WHERE avatar = assets.id)`).get(user.id).size;
  const id = randomUUID();
  const path = mediaFile(id);
  let bytes = 0;
  const limiter = new Transform({
    transform(chunk, _, done) {
      bytes += chunk.length;
      if (bytes > limit || current + bytes > STAGED_LIMIT) return done(new HttpError(413, "This file exceeds your upload limit."));
      done(null, chunk);
    },
  });
  activeUploads.add(user.id);
  try {
    await pipeline(req.iterator({ destroyOnReturn: false }), limiter, createWriteStream(path, { flags: "wx" }));
    const duration = await inspectFile(path, kind, mime);
    db.prepare("INSERT INTO assets VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, user.id, kind, mime, bytes, duration, Date.now());
    return { id };
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  } finally {
    activeUploads.delete(user.id);
  }
}

async function publish(req, user) {
  const input = await body(req);
  requireArtist(user);
  const title = field(input.title, "Release title", 120);
  const { kind, tracks, cover } = input;
  if (!Array.isArray(tracks) || tracks.length < 1 || tracks.length > 25) throw invalid("Choose between 1 and 25 tracks.");
  if (kind !== "single" && kind !== "ep" && kind !== "album" || kind === "single" && tracks.length !== 1) throw invalid("A single must have exactly one track.");
  if (input.rights !== true) throw invalid("Confirm that you can publish these files.");
  const id = randomUUID();
  return transaction(() => {
    const coverId = cover == null ? null : ownedAsset(cover, user, "image").id;
    const files = tracks.map((t) => ({ title: field(t?.title, "Track title", 120), asset: ownedAsset(t?.asset, user, "audio").id }));
    if (new Set(files.map((t) => t.asset)).size !== files.length ||
      files.some((t) => db.prepare("SELECT 1 FROM tracks WHERE asset = ?").get(t.asset))) throw invalid("Each track needs a new audio upload.");
    db.prepare("INSERT INTO releases VALUES (?, ?, ?, ?, ?, ?)").run(id, user.id, title, kind, coverId, Date.now());
    const add = db.prepare("INSERT INTO tracks VALUES (?, ?, ?, ?)");
    files.forEach((t, i) => add.run(id, i + 1, t.title, t.asset));
    return releaseView(released.get(id));
  });
}

async function recordListen(req, user, id) {
  const { seconds } = await body(req);
  const track = db.prepare("SELECT duration FROM assets JOIN tracks ON tracks.asset = assets.id WHERE assets.id = ?").get(id);
  if (!track) throw missing();
  if (!Number.isFinite(seconds) || seconds < Math.min(track.duration / 2, 30)) throw invalid("Listen longer before recording a play.");
  db.prepare("INSERT OR IGNORE INTO track_listens VALUES (?, ?, ?)").run(id, today(), user.id);
  return { ok: true };
}

async function serveMedia(req, res, id) {
  const asset = getAsset.get(id);
  if (!asset || !linked.get(id).public) throw missing();
  const total = asset.bytes;
  let start = 0;
  let end = total - 1;
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match?.[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else if (match?.[2]) start = Math.max(0, total - Number(match[2]));
    if (!match || !match[1] && !match[2] || start > end || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      res.writeHead(416, { "Content-Range": `bytes */${total}` }).end();
      return;
    }
  }
  const file = await open(mediaFile(id), "r").catch(() => { throw missing(); });
  res.writeHead(range ? 206 : 200, {
    "Content-Type": asset.mime, "Content-Length": end - start + 1, "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=300",
    ...(range ? { "Content-Range": `bytes ${start}-${end}/${total}` } : {}),
  });
  if (req.method === "HEAD") { await file.close(); res.end(); return; }
  await pipeline(createReadStream("", { fd: file, start, end }), res);
}

async function sweep() {
  db.prepare("DELETE FROM track_listens WHERE day < ?").run(today() - LISTEN_DAYS + 1);
  const expired = db.prepare("SELECT id FROM assets WHERE created < ?").all(Date.now() - DAY_MS);
  for (const { id } of expired) {
    if (linked.get(id).public) continue;
    db.prepare("DELETE FROM assets WHERE id = ?").run(id);
    await rm(mediaFile(id), { force: true });
  }
}

await sweep();
setInterval(() => { void sweep().catch((e) => console.error("catalog cleanup:", e.message)); }, DAY_MS).unref();

const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  const origin = req.headers.origin;
  if (origin && permissions.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Range");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, PATCH, OPTIONS");
    res.setHeader("Vary", "Origin");
  }
  try {
    if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
    const url = new URL(req.url, "http://localhost");
    const [, prefix, group, id] = url.pathname.split("/");
    if (prefix !== "artist-catalog") throw missing();
    if (req.method === "GET" || req.method === "HEAD") {
      if (group === "media") return await serveMedia(req, res, id);
      if (group === "artists") {
        if (id) {
          const a = approved.get(id);
          if (!a) throw missing();
          const topTrackIds = topTracks.all(today() - LISTEN_DAYS + 1, a.owner).map((t) => t.asset);
          return send(res, 200, { ...catalogProfile(a), topTrackIds });
        }
        const q = (url.searchParams.get("q") || "").trim().toLowerCase().replace(/^@/, "").slice(0, 80);
        const artists = db.prepare(`SELECT * FROM applications WHERE status='approved' AND
          (instr(handle, ?) > 0 OR instr(lower(name), ?) > 0) ORDER BY name LIMIT 30`).all(q, q);
        return send(res, 200, artists.map(artistView));
      }
      if (group === "releases" && id) {
        const r = released.get(id);
        if (!r) throw missing();
        return send(res, 200, { artist: artistView(appFor.get(r.owner)), release: releaseView(r) });
      }
      if (group === "profile" && !id && url.searchParams.has("handle")) {
        const handle = url.searchParams.get("handle");
        if (!/^[\w.-]{1,80}$/.test(handle) || handle === "." || handle === "..") throw invalid("Invalid Glint account handle.");
        const response = await fetchAccount(`/users/${encodeURIComponent(handle)}`);
        if (response.status === 404) return send(res, 200, catalogProfile(null));
        if (!response.ok) throw new HttpError(503, "Glint accounts are unavailable.");
        const owner = accountId(await response.json());
        return send(res, 200, catalogProfile(appFor.get(owner)));
      }
    }
    if (!["studio", "applications", "profile", "assets", "releases", "listens"].includes(group)) throw missing();
    const user = await actor(req);
    if (req.method === "GET" && group === "studio") {
      const application = appFor.get(user.id);
      const pending = user.admin ? db.prepare("SELECT * FROM applications WHERE status='pending' AND owner<>? ORDER BY submitted").all(user.id) : [];
      const { artist, releases } = catalogProfile(application);
      return send(res, 200, { application: applicationView(application), pending: pending.map(applicationView), releases, avatar: artist?.avatar ?? null });
    }
    if (req.method === "GET" && group === "profile" && !id) return send(res, 200, catalogProfile(appFor.get(user.id)));
    if (req.method === "POST" && group === "applications" && !id) return send(res, 201, await apply(req, user));
    if (req.method === "PATCH" && group === "applications" && id) return send(res, 200, await review(req, user, id));
    if (req.method === "PATCH" && group === "profile") return send(res, 200, await editProfile(req, user));
    if (req.method === "POST" && group === "assets") return send(res, 201, await upload(req, user, url.searchParams.get("kind")));
    if (req.method === "POST" && group === "releases" && !id) return send(res, 201, await publish(req, user));
    if (req.method === "POST" && group === "listens" && id) return send(res, 200, await recordListen(req, user, id));
    throw missing();
  } catch (error) {
    if (res.headersSent || res.destroyed) return;
    if (!(error instanceof HttpError)) console.error("artist catalog:", error.message);
    send(res, error.status ?? 500, { error: error instanceof HttpError ? error.message : "The artist catalog couldn't finish this request." });
  }
});

server.requestTimeout = 240_000;
server.listen(port, "127.0.0.1", () => console.log(`Artist catalog listening on ${port}`));
