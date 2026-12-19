//! Wire primitives and packet ids. Everything version-specific lives in `id`.

/// Minecraft 26.1
pub const PROTOCOL: i32 = 775;
pub const VERSION_NAME: &str = "26.1";

pub mod id {
    // serverbound
    pub const HANDSHAKE: i32 = 0x00;
    pub const STATUS_REQUEST: i32 = 0x00;
    pub const STATUS_PING: i32 = 0x01;
    pub const LOGIN_HELLO: i32 = 0x00;
    pub const LOGIN_QUERY_ANSWER: i32 = 0x02;
    pub const LOGIN_ACK: i32 = 0x03;
    pub const CFG_FINISH_ACK: i32 = 0x03;
    pub const CFG_KNOWN_PACKS_ANSWER: i32 = 0x07;
    pub const PLAY_POS: i32 = 0x1e;
    pub const PLAY_POS_LOOK: i32 = 0x1f;
    // clientbound
    pub const STATUS_RESPONSE: i32 = 0x00;
    pub const STATUS_PONG: i32 = 0x01;
    pub const LOGIN_DISCONNECT: i32 = 0x00;
    pub const LOGIN_FINISHED: i32 = 0x02;
    pub const LOGIN_QUERY: i32 = 0x04;
    pub const CFG_PAYLOAD: i32 = 0x01;
    pub const CFG_DISCONNECT: i32 = 0x02;
    pub const CFG_FINISH: i32 = 0x03;
    pub const CFG_REGISTRY: i32 = 0x07;
    pub const CFG_KNOWN_PACKS: i32 = 0x0e;
    pub const PLAY_BATCH_FINISHED: i32 = 0x0b;
    pub const PLAY_BATCH_START: i32 = 0x0c;
    pub const PLAY_PAYLOAD: i32 = 0x18;
    pub const PLAY_GAME_EVENT: i32 = 0x26;
    pub const PLAY_KEEPALIVE_C: i32 = 0x2c;
    pub const PLAY_CHUNK: i32 = 0x2d;
    pub const PLAY_LOGIN: i32 = 0x31;
    pub const PLAY_ABILITIES: i32 = 0x40;
    pub const PLAY_POSITION: i32 = 0x48;
    pub const PLAY_CENTER_CHUNK: i32 = 0x5e;
    pub const PLAY_ATTRIBUTES: i32 = 0x83;
}

#[derive(Debug)]
#[allow(dead_code)]
pub struct Bad(pub &'static str);
pub type R<T> = Result<T, Bad>;

pub fn put_varint(b: &mut Vec<u8>, v: i32) {
    let mut v = v as u32;
    loop {
        if v & !0x7f == 0 {
            b.push(v as u8);
            return;
        }
        b.push((v & 0x7f) as u8 | 0x80);
        v >>= 7;
    }
}
pub fn put_str(b: &mut Vec<u8>, s: &str) {
    put_varint(b, s.len() as i32);
    b.extend_from_slice(s.as_bytes());
}
pub fn put_i32(b: &mut Vec<u8>, v: i32) {
    b.extend_from_slice(&v.to_be_bytes());
}
pub fn put_i64(b: &mut Vec<u8>, v: i64) {
    b.extend_from_slice(&v.to_be_bytes());
}
pub fn put_f32(b: &mut Vec<u8>, v: f32) {
    b.extend_from_slice(&v.to_be_bytes());
}
pub fn put_f64(b: &mut Vec<u8>, v: f64) {
    b.extend_from_slice(&v.to_be_bytes());
}

/// Length-prefixed packet: varint(len) varint(id) body.
pub fn frame(id: i32, body: &[u8]) -> Vec<u8> {
    let mut inner = Vec::with_capacity(body.len() + 5);
    put_varint(&mut inner, id);
    inner.extend_from_slice(body);
    let mut out = Vec::with_capacity(inner.len() + 5);
    put_varint(&mut out, inner.len() as i32);
    out.extend_from_slice(&inner);
    out
}

/// A plain-text component as network NBT (a nameless root TAG_String).
pub fn nbt_text(s: &str) -> Vec<u8> {
    let mut b = vec![0x08];
    b.extend_from_slice(&(s.len() as u16).to_be_bytes());
    b.extend_from_slice(s.as_bytes());
    b
}

pub fn json_escape(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            '\n' => o.push_str("\\n"),
            c if (c as u32) < 0x20 => o.push(' '),
            c => o.push(c),
        }
    }
    o
}

pub struct Reader<'a> {
    d: &'a [u8],
    p: usize,
}
impl<'a> Reader<'a> {
    pub fn new(d: &'a [u8]) -> Self {
        Reader { d, p: 0 }
    }
    pub fn rest(&self) -> &'a [u8] {
        &self.d[self.p..]
    }
    pub fn take(&mut self, n: usize) -> R<&'a [u8]> {
        if self.d.len() - self.p < n {
            return Err(Bad("short packet"));
        }
        let s = &self.d[self.p..self.p + n];
        self.p += n;
        Ok(s)
    }
    pub fn u8(&mut self) -> R<u8> {
        Ok(self.take(1)?[0])
    }
    pub fn bool(&mut self) -> R<bool> {
        Ok(self.u8()? != 0)
    }
    pub fn u16(&mut self) -> R<u16> {
        let b = self.take(2)?;
        Ok(u16::from_be_bytes([b[0], b[1]]))
    }
    pub fn f64(&mut self) -> R<f64> {
        let b = self.take(8)?;
        Ok(f64::from_be_bytes(b.try_into().unwrap()))
    }
    pub fn varint(&mut self) -> R<i32> {
        let mut v: u32 = 0;
        for i in 0..5 {
            let b = self.u8()?;
            v |= ((b & 0x7f) as u32) << (7 * i);
            if b & 0x80 == 0 {
                return Ok(v as i32);
            }
        }
        Err(Bad("varint too long"))
    }
    pub fn string(&mut self, max_chars: usize) -> R<String> {
        let n = self.varint()?;
        if n < 0 || n as usize > max_chars * 4 {
            return Err(Bad("string too long"));
        }
        let s = std::str::from_utf8(self.take(n as usize)?).map_err(|_| Bad("bad utf8"))?;
        if s.chars().count() > max_chars {
            return Err(Bad("string too long"));
        }
        Ok(s.to_string())
    }
    pub fn uuid(&mut self) -> R<[u8; 16]> {
        Ok(self.take(16)?.try_into().unwrap())
    }
}
