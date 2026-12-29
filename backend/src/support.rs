//! Helpers that reproduce what the TypeScript relied on: JavaScript
//! truthiness and stringification, `path-utils.ts`, `Buffer`/`btoa` base64 and
//! the SHA-256 of `node:crypto`.

use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Value};

pub type R = Result<Value, MethodError>;

/// JavaScript truthiness of a JSON value.
pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|f| f != 0.0 && !f.is_nan()).unwrap_or(true),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// `${value}` for a JSON value.
pub fn to_js_string(v: &Value) -> String {
    match v {
        Value::Null => "null".to_owned(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                i.to_string()
            } else if let Some(u) = n.as_u64() {
                u.to_string()
            } else {
                let f = n.as_f64().unwrap_or(0.0);
                if f.fract() == 0.0 && f.abs() < 1e21 {
                    format!("{}", f as i128)
                } else {
                    format!("{f}")
                }
            }
        }
        Value::String(s) => s.clone(),
        Value::Array(items) => items
            .iter()
            .map(|item| if item.is_null() { String::new() } else { to_js_string(item) })
            .collect::<Vec<_>>()
            .join(","),
        Value::Object(_) => "[object Object]".to_owned(),
    }
}

/// The message V8 raises for a property read on `null`.
pub fn null_read_message(prop: &str) -> String {
    format!("Cannot read properties of null (reading '{prop}')")
}

/// `value.<key>` for a value that may not be an object (`undefined` reads as null).
pub fn prop<'a>(v: &'a Value, key: &str) -> &'a Value {
    const NULL: Value = Value::Null;
    v.get(key).unwrap_or(&NULL)
}

/// A JSON number as a double.
pub fn num(v: &Value) -> Option<f64> {
    v.as_f64()
}

/// A double the way JavaScript would serialise it: an integral value is an integer.
pub fn js_number(f: f64) -> Value {
    if f.fract() == 0.0 && f.abs() < 9.0e15 {
        json!(f as i64)
    } else {
        json!(f)
    }
}

/// `Number.isSafeInteger`
pub fn is_safe_integer(f: f64) -> bool {
    f.is_finite() && f.fract() == 0.0 && f.abs() <= 9_007_199_254_740_991.0
}

/// UTF-16 length of a string (`String#length`).
pub fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

/// `{ ok, appletId, pid, nodeVersion, serverTs }` of the liveness probe.
pub fn health(ctx: &Ctx, default_applet_id: &str) -> R {
    let applet = if ctx.applet_id.is_empty() { default_applet_id.to_owned() } else { ctx.applet_id.clone() };
    Ok(json!({ "ok": true, "appletId": applet, "pid": 0, "nodeVersion": "unknown", "serverTs": rp_applet_guest::now_ms() as i64 }))
}

pub fn validation(phase: &str) -> MethodError {
    MethodError::coded("METHOD_VALIDATION_FAILED", format!("Validation failed for {phase}"))
}

// ── path-utils.ts ───────────────────────────────────────────────────

fn is_sep(c: char) -> bool {
    c == '/' || c == '\\'
}

fn trim_trailing_seps(s: &str) -> &str {
    s.trim_end_matches(is_sep)
}

/// `node:path` `basename` for a path with `/` or `\` separators.
pub fn node_basename(path: &str) -> String {
    let trimmed = trim_trailing_seps(path);
    trimmed.rsplit(is_sep).next().unwrap_or("").to_owned()
}

// ── base64 and SHA-256 ──────────────────────────────────────────────

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Standard padded base64 (`btoa`, `Buffer#toString("base64")`).
pub fn base64_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16) | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8) | u32::from(*chunk.get(2).unwrap_or(&0));
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { ALPHABET[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { ALPHABET[n as usize & 63] as char } else { '=' });
    }
    out
}

