//! Reading the deep, loosely shaped JSON that YouTube and SoundCloud answer with. Indexing a
//! `serde_json::Value` with `v["a"]["b"]` never panics (missing keys are `Null`), so lookups
//! chain; these helpers cover the rest.

use serde_json::{Map, Value};

pub type Obj = Map<String, Value>;

/// The items of an array, or none.
pub fn arr(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}

/// A string with its whitespace trimmed, `None` when empty.
pub fn trimmed(v: &Value) -> Option<String> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned)
}

/// The first object found under `key` anywhere inside `v` (depth first).
pub fn find_first<'a>(v: &'a Value, key: &str) -> Option<&'a Value> {
    match v {
        Value::Array(items) => items.iter().find_map(|item| find_first(item, key)),
        Value::Object(map) => {
            if let Some(direct) = map.get(key).filter(|d| d.is_object()) {
                return Some(direct);
            }
            map.values().find_map(|child| find_first(child, key))
        }
        _ => None,
    }
}

/// Visits every object inside `v`; returning `true` stops descending into that object.
pub fn walk<'a>(v: &'a Value, visit: &mut dyn FnMut(&'a Obj) -> bool) {
    match v {
        Value::Array(items) => items.iter().for_each(|item| walk(item, visit)),
        Value::Object(map) => {
            if visit(map) {
                return;
            }
            for child in map.values() {
                walk(child, visit);
            }
        }
        _ => {}
    }
}

/// A number, accepting numeric strings too.
pub fn num(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) if !s.is_empty() => s.parse().ok(),
        _ => None,
    }
}
