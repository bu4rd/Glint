//! Everything the client is ever sent about the world, built once at startup.
//! The world is a single bedrock block at (0,0,0) in an otherwise empty overworld.
use crate::{protocol::*, registries::REGISTRIES};

pub const ENTITY_ID: i32 = 1;
pub const SPAWN: (f64, f64, f64) = (0.5, 1.0, 0.5);
const BEDROCK_STATE: i32 = 85; // minecraft:bedrock default block state id (26.1)
const MIN_Y: i32 = -64;
const SECTIONS: usize = 24; // overworld: -64..320
const ATTR_JUMP_STRENGTH: i32 = 15;
const ATTR_MOVEMENT_SPEED: i32 = 22;

fn registry_index(registry: &str, entry: &str) -> i32 {
    REGISTRIES
        .iter()
        .find(|(r, _)| *r == registry)
        .and_then(|(_, e)| e.iter().position(|x| *x == entry))
        .unwrap_or_else(|| panic!("{entry} missing from {registry}")) as i32
}

/// Known-packs request + all registries as bare ids (the client has the data itself).
pub fn config_known_packs() -> Vec<u8> {
    let mut b = Vec::new();
    put_varint(&mut b, 1);
    put_str(&mut b, "minecraft");
    put_str(&mut b, "core");
    put_str(&mut b, VERSION_NAME);
    frame(id::CFG_KNOWN_PACKS, &b)
}

pub fn config_registries_and_finish() -> Vec<u8> {
    let mut out = Vec::new();
    for (name, entries) in REGISTRIES {
        let mut b = Vec::new();
        put_str(&mut b, name);
        put_varint(&mut b, entries.len() as i32);
        for e in *entries {
            put_str(&mut b, e);
            b.push(0); // no inline data: use the client's copy
        }
        out.extend(frame(id::CFG_REGISTRY, &b));
    }
    out.extend(frame(id::CFG_FINISH, &[]));
    out
}

fn paletted_air_single(b: &mut Vec<u8>, value: i32) {
    b.push(0); // bits per entry: single valued
    put_varint(b, value);
}

fn chunk_sections() -> Vec<u8> {
    let plains = registry_index("minecraft:worldgen/biome", "minecraft:plains");
    let mut b = Vec::new();
    for s in 0..SECTIONS {
        if s == (0 - MIN_Y) as usize / 16 {
            b.extend_from_slice(&1i16.to_be_bytes()); // non-empty block count
            b.extend_from_slice(&0i16.to_be_bytes()); // fluid count
            b.push(4); // indirect palette, 4 bits per entry
            put_varint(&mut b, 2);
            put_varint(&mut b, 0); // air
            put_varint(&mut b, BEDROCK_STATE);
            for i in 0..256 {
                // 4096 entries * 4 bits; entry 0 (x=0,y=0,z=0) -> palette index 1
                put_i64(&mut b, if i == 0 { 1 } else { 0 });
            }
        } else {
            b.extend_from_slice(&0i16.to_be_bytes());
            b.extend_from_slice(&0i16.to_be_bytes());
            paletted_air_single(&mut b, 0);
        }
        paletted_air_single(&mut b, plains); // biomes
    }
    b
}

fn chunk_packet() -> Vec<u8> {
    let mut b = Vec::new();
    put_i32(&mut b, 0);
    put_i32(&mut b, 0);
    // heightmaps: WORLD_SURFACE(1) and MOTION_BLOCKING(4); 9 bits/entry, 7 per long, 37 longs
    put_varint(&mut b, 2);
    for ty in [1, 4] {
        put_varint(&mut b, ty);
        put_varint(&mut b, 37);
        for i in 0..37 {
            put_i64(&mut b, if i == 0 { (1 - MIN_Y) as i64 } else { 0 });
        }
    }
    let sections = chunk_sections();
    put_varint(&mut b, sections.len() as i32);
    b.extend(sections);
    put_varint(&mut b, 0); // block entities
    // light: full sky light in every section (24 + 1 above + 1 below)
    put_varint(&mut b, 1);
    put_i64(&mut b, (1i64 << (SECTIONS + 2)) - 1);
    put_varint(&mut b, 0); // block light mask
    put_varint(&mut b, 0); // empty sky mask
    put_varint(&mut b, 0); // empty block mask
    put_varint(&mut b, (SECTIONS + 2) as i32);
    for _ in 0..SECTIONS + 2 {
        put_varint(&mut b, 2048);
        b.extend(std::iter::repeat(0xffu8).take(2048));
    }
    put_varint(&mut b, 0); // block light arrays
    frame(id::PLAY_CHUNK, &b)
}

pub fn position_packet(teleport_id: i32) -> Vec<u8> {
    let mut b = Vec::new();
    put_varint(&mut b, teleport_id);
    for v in [SPAWN.0, SPAWN.1, SPAWN.2, 0.0, 0.0, 0.0] {
        put_f64(&mut b, v);
    }
    put_f32(&mut b, 0.0);
    put_f32(&mut b, 0.0);
    b.extend_from_slice(&0u32.to_be_bytes()); // no relative flags
    frame(id::PLAY_POSITION, &b)
}

/// The whole play-state intro as one buffer.
pub fn play_init() -> Vec<u8> {
    let mut out = Vec::new();
    // Login
    let mut b = Vec::new();
    put_i32(&mut b, ENTITY_ID);
    b.push(0); // hardcore
    put_varint(&mut b, 1);
    put_str(&mut b, "minecraft:overworld");
    put_varint(&mut b, 1000); // max players (display only)
    put_varint(&mut b, 2); // view distance
    put_varint(&mut b, 2); // simulation distance
    b.push(1); // reduced debug info
    b.push(0); // respawn screen
    b.push(0); // limited crafting
    put_varint(&mut b, registry_index("minecraft:dimension_type", "minecraft:overworld"));
    put_str(&mut b, "minecraft:overworld");
    put_i64(&mut b, 0); // hashed seed
    b.push(2); // adventure mode
    b.push(0xff); // no previous game mode
    b.push(0); // debug
    b.push(0); // flat
    b.push(0); // no death location
    put_varint(&mut b, 0); // portal cooldown
    put_varint(&mut b, 63); // sea level
    b.push(0); // enforces secure chat
    out.extend(frame(id::PLAY_LOGIN, &b));
    // Abilities: invulnerable only
    let mut b = vec![0x01];
    put_f32(&mut b, 0.0);
    put_f32(&mut b, 0.1);
    out.extend(frame(id::PLAY_ABILITIES, &b));
    // Attributes: cannot walk, cannot jump
    let mut b = Vec::new();
    put_varint(&mut b, ENTITY_ID);
    put_varint(&mut b, 2);
    for (k, v) in [(ATTR_MOVEMENT_SPEED, 0.0), (ATTR_JUMP_STRENGTH, 0.0)] {
        put_varint(&mut b, k);
        put_f64(&mut b, v);
        put_varint(&mut b, 0);
    }
    out.extend(frame(id::PLAY_ATTRIBUTES, &b));
    // start waiting for level chunks
    let mut b = vec![13];
    put_f32(&mut b, 0.0);
    out.extend(frame(id::PLAY_GAME_EVENT, &b));
    let mut b = Vec::new();
    put_varint(&mut b, 0);
    put_varint(&mut b, 0);
    out.extend(frame(id::PLAY_CENTER_CHUNK, &b));
    out.extend(position_packet(1));
    out.extend(frame(id::PLAY_BATCH_START, &[]));
    out.extend(chunk_packet());
    let mut b = Vec::new();
    put_varint(&mut b, 1);
    out.extend(frame(id::PLAY_BATCH_FINISHED, &b));
    out
}
