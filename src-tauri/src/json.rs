use serde_json::{Map, Value};

pub type Obj = Map<String, Value>;

pub fn arr(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}

pub fn trimmed(v: &Value) -> Option<String> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned)
}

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

pub fn num(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) if !s.is_empty() => s.parse().ok(),
        _ => None,
    }
}
