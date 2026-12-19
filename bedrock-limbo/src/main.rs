//! bedrock-limbo: a Minecraft 26.1 limbo. One bedrock block, nobody can move,
//! Velocity modern forwarding only, optional "send everyone back when the real server is up".
mod config;
mod protocol;
mod registries;
mod sha256;
mod world;

use protocol::*;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

const MAX_CONNECTIONS: usize = 4096;
const MAX_PACKET: usize = 1 << 16;
const FORWARDING_CHANNEL: &str = "velocity:player_info";
const QUERY_ID: i32 = 7;

struct Shared {
    secret: Vec<u8>,
    return_server: Option<String>,
    target_up: AtomicBool,
    online: AtomicUsize,
    known_packs: Vec<u8>,
    registries: Vec<u8>,
    play_init: Vec<u8>,
}

struct Conn {
    s: TcpStream,
    buf: Vec<u8>,
}

enum Poll {
    Packet(Vec<u8>),
    Idle,
}

impl Conn {
    fn send(&mut self, data: &[u8]) -> R<()> {
        self.s.write_all(data).map_err(|_| Bad("write failed"))
    }

    /// Next packet payload (id + body). `Idle` after a 1s read timeout with nothing complete yet.
    fn poll(&mut self) -> R<Poll> {
        loop {
            // try to parse a frame from the buffer
            let mut len: u32 = 0;
            let mut n = 0;
            let mut complete = false;
            while n < self.buf.len() && n < 3 {
                let b = self.buf[n];
                len |= ((b & 0x7f) as u32) << (7 * n);
                n += 1;
                if b & 0x80 == 0 {
                    complete = true;
                    break;
                }
            }
            if complete {
                let len = len as usize;
                if len == 0 || len > MAX_PACKET {
                    return Err(Bad("bad packet length"));
                }
                if self.buf.len() >= n + len {
                    let pkt = self.buf[n..n + len].to_vec();
                    self.buf.drain(..n + len);
                    return Ok(Poll::Packet(pkt));
                }
            } else if n >= 3 {
                return Err(Bad("bad packet length"));
            }
            let mut tmp = [0u8; 2048];
            match self.s.read(&mut tmp) {
                Ok(0) => return Err(Bad("closed")),
                Ok(k) => self.buf.extend_from_slice(&tmp[..k]),
                Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {
                    return Ok(Poll::Idle)
                }
                Err(_) => return Err(Bad("read failed")),
            }
        }
    }

    /// Wait for a packet; fail after `secs`.
    fn expect(&mut self, secs: u64) -> R<Vec<u8>> {
        let end = Instant::now() + Duration::from_secs(secs);
        loop {
            match self.poll()? {
                Poll::Packet(p) => return Ok(p),
                Poll::Idle if Instant::now() > end => return Err(Bad("timed out")),
                Poll::Idle => {}
            }
        }
    }

    /// Wait for a specific packet id, skipping everything else.
    fn expect_id(&mut self, want: i32, secs: u64) -> R<Vec<u8>> {
        let end = Instant::now() + Duration::from_secs(secs);
        loop {
            let left = end.saturating_duration_since(Instant::now()).as_secs().max(1);
            let p = self.expect(left)?;
            let mut r = Reader::new(&p);
            if r.varint()? == want {
                return Ok(r.rest().to_vec());
            }
            if Instant::now() > end {
                return Err(Bad("timed out"));
            }
        }
    }
}

fn status_json(online: usize) -> String {
    format!(
        "{{\"version\":{{\"name\":\"{VERSION_NAME}\",\"protocol\":{PROTOCOL}}},\"players\":{{\"max\":1000,\"online\":{online}}},\"description\":{{\"text\":\"limbo\"}}}}"
    )
}

fn login_kick(c: &mut Conn, msg: &str) {
    let mut b = Vec::new();
    put_str(&mut b, &format!("{{\"text\":\"{}\"}}", json_escape(msg)));
    let _ = c.send(&frame(id::LOGIN_DISCONNECT, &b));
}

fn handle(mut c: Conn, sh: &Shared) -> R<()> {
    let _ = c.s.set_nodelay(true);
    let _ = c.s.set_read_timeout(Some(Duration::from_secs(1)));
    let _ = c.s.set_write_timeout(Some(Duration::from_secs(10)));

    // --- handshake
    let p = c.expect(10)?;
    let mut r = Reader::new(&p);
    if r.varint()? != id::HANDSHAKE {
        return Err(Bad("expected handshake"));
    }
    let proto = r.varint()?;
    let _host = r.string(1024)?;
    let _port = r.u16()?;
    let next = r.varint()?;

    if next == 1 {
        // --- status
        c.expect_id(id::STATUS_REQUEST, 10)?;
        let mut b = Vec::new();
        put_str(&mut b, &status_json(sh.online.load(Relaxed)));
        c.send(&frame(id::STATUS_RESPONSE, &b))?;
        let ping = c.expect_id(id::STATUS_PING, 10)?;
        return c.send(&frame(id::STATUS_PONG, &ping));
    }
    if next != 2 && next != 3 {
        return Err(Bad("bad intent"));
    }
    if proto != PROTOCOL {
        login_kick(&mut c, &format!("This server runs Minecraft {VERSION_NAME}."));
        return Err(Bad("wrong version"));
    }

    // --- login with Velocity modern forwarding
    let body = c.expect_id(id::LOGIN_HELLO, 10)?;
    let mut r = Reader::new(&body);
    let _name = r.string(16)?;
    let mut q = Vec::new();
    put_varint(&mut q, QUERY_ID);
    put_str(&mut q, FORWARDING_CHANNEL);
    q.push(1); // highest forwarding version we understand (plain, no chat key)
    c.send(&frame(id::LOGIN_QUERY, &q))?;
    let body = c.expect_id(id::LOGIN_QUERY_ANSWER, 10)?;
    let mut r = Reader::new(&body);
    if r.varint()? != QUERY_ID || !r.bool()? {
        login_kick(&mut c, "This server can only be joined through the proxy.");
        return Err(Bad("not from velocity"));
    }
    let data = r.rest();
    if data.len() < 32 + 1 || !sha256::ct_eq(&data[..32], &sha256::hmac_sha256(&sh.secret, &data[32..])) {
        login_kick(&mut c, "Unable to verify player details (forwarding secret mismatch).");
        return Err(Bad("bad forwarding signature"));
    }
    let mut r = Reader::new(&data[32..]);
    let version = r.varint()?;
    if version != 1 {
        login_kick(&mut c, "Unsupported forwarding version.");
        return Err(Bad("forwarding version"));
    }
    let _addr = r.string(1024)?;
    let uuid = r.uuid()?;
    let name = r.string(16)?;
    let mut props = Vec::new();
    for _ in 0..r.varint()?.clamp(0, 32) {
        let n = r.string(64)?;
        let v = r.string(32767)?;
        let sig = if r.bool()? { Some(r.string(1024)?) } else { None };
        props.push((n, v, sig));
    }

    let mut b = Vec::new();
    b.extend_from_slice(&uuid);
    put_str(&mut b, &name);
    put_varint(&mut b, props.len() as i32);
    for (n, v, sig) in &props {
        put_str(&mut b, n);
        put_str(&mut b, v);
        match sig {
            Some(s) => {
                b.push(1);
                put_str(&mut b, s);
            }
            None => b.push(0),
        }
    }
    c.send(&frame(id::LOGIN_FINISHED, &b))?;
    c.expect_id(id::LOGIN_ACK, 10)?;

    // --- configuration
    let mut brand = Vec::new();
    put_str(&mut brand, "minecraft:brand");
    put_str(&mut brand, "limbo");
    c.send(&frame(id::CFG_PAYLOAD, &brand))?;
    c.send(&sh.known_packs)?;
    let body = c.expect_id(id::CFG_KNOWN_PACKS_ANSWER, 20)?;
    let mut r = Reader::new(&body);
    let mut has_core = false;
    for _ in 0..r.varint()?.clamp(0, 64) {
        let (ns, id_, ver) = (r.string(64)?, r.string(64)?, r.string(64)?);
        has_core |= ns == "minecraft" && id_ == "core" && ver == VERSION_NAME;
    }
    if !has_core {
        let mut b = nbt_text(&format!("Your client does not have the Minecraft {VERSION_NAME} core data pack."));
        b.shrink_to_fit();
        let _ = c.send(&frame(id::CFG_DISCONNECT, &b));
        return Err(Bad("no core pack"));
    }
    c.send(&sh.registries)?;
    c.expect_id(id::CFG_FINISH_ACK, 20)?;

    // --- play
    c.send(&sh.play_init)?;
    sh.online.fetch_add(1, Relaxed);
    eprintln!("[limbo] {name} joined");
    let res = play(&mut c, sh);
    sh.online.fetch_sub(1, Relaxed);
    eprintln!("[limbo] {name} left");
    res
}

fn play(c: &mut Conn, sh: &Shared) -> R<()> {
    let start = Instant::now();
    let mut last_in = Instant::now();
    let mut next_keepalive = Instant::now() + Duration::from_secs(10);
    let mut last_return = Instant::now() - Duration::from_secs(60);
    let mut teleport = 1;
    loop {
        match c.poll()? {
            Poll::Packet(p) => {
                last_in = Instant::now();
                let mut r = Reader::new(&p);
                let pid = r.varint()?;
                if pid == id::PLAY_POS || pid == id::PLAY_POS_LOOK {
                    let (x, y, z) = (r.f64()?, r.f64()?, r.f64()?);
                    let (dx, dy, dz) = (x - world::SPAWN.0, y - world::SPAWN.1, z - world::SPAWN.2);
                    if dx * dx + dz * dz > 0.25 || dy.abs() > 0.5 {
                        teleport += 1;
                        c.send(&world::position_packet(teleport))?;
                    }
                }
            }
            Poll::Idle => {
                if last_in.elapsed() > Duration::from_secs(30) {
                    return Err(Bad("timed out"));
                }
            }
        }
        let now = Instant::now();
        if now >= next_keepalive {
            next_keepalive = now + Duration::from_secs(10);
            let mut b = Vec::new();
            put_i64(&mut b, start.elapsed().as_millis() as i64);
            c.send(&frame(id::PLAY_KEEPALIVE_C, &b))?;
        }
        if let Some(server) = &sh.return_server {
            if sh.target_up.load(Relaxed) && last_return.elapsed() > Duration::from_secs(8) {
                last_return = Instant::now();
                // BungeeCord-style "Connect" message; Velocity handles it on bungeecord:main.
                let mut b = Vec::new();
                put_str(&mut b, "bungeecord:main");
                for s in ["Connect", server.as_str()] {
                    b.extend_from_slice(&(s.len() as u16).to_be_bytes());
                    b.extend_from_slice(s.as_bytes());
                }
                c.send(&frame(id::PLAY_PAYLOAD, &b))?;
            }
        }
    }
}

/// True when a Minecraft server answers a status request at `addr`.
fn probe(addr: &str) -> bool {
    let Some(sa) = addr.to_socket_addrs().ok().and_then(|mut a| a.next()) else { return false };
    let Ok(mut s) = TcpStream::connect_timeout(&sa, Duration::from_secs(1)) else { return false };
    let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = s.set_write_timeout(Some(Duration::from_secs(2)));
    let mut hs = Vec::new();
    put_varint(&mut hs, PROTOCOL);
    put_str(&mut hs, "limbo");
    hs.extend_from_slice(&0u16.to_be_bytes());
    put_varint(&mut hs, 1);
    let mut out = frame(id::HANDSHAKE, &hs);
    out.extend(frame(id::STATUS_REQUEST, &[]));
    if s.write_all(&out).is_err() {
        return false;
    }
    let mut first = [0u8; 1];
    matches!(s.read(&mut first), Ok(1))
}

fn main() {
    let path = std::env::args().nth(1).unwrap_or_else(|| "limbo.properties".into());
    let cfg = match config::load(&path) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("[limbo] {e}");
            std::process::exit(1);
        }
    };
    let sh = Arc::new(Shared {
        secret: cfg.secret,
        return_server: cfg.return_server.clone(),
        target_up: AtomicBool::new(false),
        online: AtomicUsize::new(0),
        known_packs: world::config_known_packs(),
        registries: world::config_registries_and_finish(),
        play_init: world::play_init(),
    });
    let listener = match TcpListener::bind(("0.0.0.0", cfg.port)) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("[limbo] cannot bind port {}: {e}", cfg.port);
            std::process::exit(1);
        }
    };
    eprintln!("[limbo] Minecraft {VERSION_NAME} limbo listening on :{} (Velocity modern forwarding)", cfg.port);
    if let Some(name) = &cfg.return_server {
        eprintln!("[limbo] players will be sent to '{name}' once {} is up", cfg.return_address);
        let sh = sh.clone();
        let addr = cfg.return_address.clone();
        thread::spawn(move || loop {
            let up = probe(&addr);
            if up != sh.target_up.swap(up, Relaxed) {
                eprintln!("[limbo] {addr} is now {}", if up { "UP" } else { "down" });
            }
            thread::sleep(Duration::from_secs(3));
        });
    }
    let live = Arc::new(AtomicUsize::new(0));
    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        if live.load(Relaxed) >= MAX_CONNECTIONS {
            continue;
        }
        live.fetch_add(1, Relaxed);
        let (sh, live2) = (sh.clone(), live.clone());
        let spawned = thread::Builder::new().stack_size(128 * 1024).spawn(move || {
            let _ = handle(Conn { s: stream, buf: Vec::new() }, &sh);
            live2.fetch_sub(1, Relaxed);
        });
        if spawned.is_err() {
            live.fetch_sub(1, Relaxed);
        }
    }
}
