//! The Zod params schemas of `defineMethod`: a `z.object({...})` reads the
//! declared keys, drops the rest, applies defaults and fails with
//! `METHOD_VALIDATION_FAILED` ("Validation failed for params") on a mismatch.

use crate::support::{js_number, num, utf16_len, validation};
use rp_applet_guest::MethodError;
use serde_json::{Map, Value};

#[derive(Clone, Copy)]
pub enum Kind {
    /// `z.string()` with `.min(min).max(max)` (UTF-16 lengths).
    Str { min: usize, max: usize },
    /// `z.string().regex(/^[0-9a-f]{64}$/)`
    Hex64,
    /// `z.number()` with `.int()`, `.min()`, `.max()`.
    Num { min: Option<f64>, max: Option<f64>, int: bool },
    Bool,
    Enum(&'static [&'static str]),
    /// `z.array(z.tuple([z.number(), z.number()])).min(2)`
    Points,
    /// `z.array(z.object({ type: enum, x?: number, ... })).min(1)` of `drawPath`.
    Commands,
    /// `z.unknown()`
    Unknown,
}

#[derive(Clone, Copy)]
pub enum Req {
    Required,
    Optional,
    DefaultBool(bool),
    DefaultStr(&'static str),
}

#[derive(Clone, Copy)]
pub struct Field {
    pub key: &'static str,
    pub kind: Kind,
    pub req: Req,
}

pub const fn string(key: &'static str) -> Field {
    Field { key, kind: Kind::Str { min: 0, max: usize::MAX }, req: Req::Required }
}
pub const fn opt_string(key: &'static str) -> Field {
    Field { key, kind: Kind::Str { min: 0, max: usize::MAX }, req: Req::Optional }
}
pub const fn bounded_string(key: &'static str, min: usize, max: usize) -> Field {
    Field { key, kind: Kind::Str { min, max }, req: Req::Required }
}
pub const fn number(key: &'static str) -> Field {
    Field { key, kind: Kind::Num { min: None, max: None, int: false }, req: Req::Required }
}
pub const fn opt_number(key: &'static str) -> Field {
    Field { key, kind: Kind::Num { min: None, max: None, int: false }, req: Req::Optional }
}
/// `z.number().min(min)` / `.max(max)` / `.int()`
pub const fn ranged(key: &'static str, min: Option<f64>, max: Option<f64>, int: bool) -> Field {
    Field { key, kind: Kind::Num { min, max, int }, req: Req::Required }
}
pub const fn opt_ranged(key: &'static str, min: Option<f64>, max: Option<f64>, int: bool) -> Field {
    Field { key, kind: Kind::Num { min, max, int }, req: Req::Optional }
}
pub const fn opt_bool(key: &'static str) -> Field {
    Field { key, kind: Kind::Bool, req: Req::Optional }
}
pub const fn field(key: &'static str, kind: Kind, req: Req) -> Field {
    Field { key, kind, req }
}

fn check_number(v: &Value, min: Option<f64>, max: Option<f64>, int: bool) -> Option<Value> {
    let f = num(v)?;
    if !f.is_finite() || (int && f.fract() != 0.0) {
        return None;
    }
    if min.is_some_and(|m| f < m) || max.is_some_and(|m| f > m) {
        return None;
    }
    Some(js_number(f))
}

const COMMAND_TYPES: [&str; 6] = ["moveTo", "lineTo", "quadraticCurveTo", "cubicCurveTo", "arcTo", "closePath"];
const COMMAND_NUMBERS: [&str; 10] = ["x", "y", "cpx", "cpy", "cp1x", "cp1y", "cp2x", "cp2y", "rx", "ry"];

fn check(kind: Kind, v: &Value) -> Option<Value> {
    match kind {
        Kind::Str { min, max } => {
            let s = v.as_str()?;
            let len = utf16_len(s);
            (len >= min && len <= max).then(|| v.clone())
        }
        Kind::Hex64 => {
            let s = v.as_str()?;
            (s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))).then(|| v.clone())
        }
        Kind::Num { min, max, int } => check_number(v, min, max, int),
        Kind::Bool => v.is_boolean().then(|| v.clone()),
        Kind::Enum(options) => v.as_str().filter(|s| options.contains(s)).map(|_| v.clone()),
        Kind::Points => {
            let items = v.as_array().filter(|a| a.len() >= 2)?;
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                let pair = item.as_array().filter(|p| p.len() == 2)?;
                out.push(Value::Array(vec![check_number(&pair[0], None, None, false)?, check_number(&pair[1], None, None, false)?]));
            }
            Some(Value::Array(out))
        }
        Kind::Commands => {
            let items = v.as_array().filter(|a| !a.is_empty())?;
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                let object = item.as_object()?;
                let mut command = Map::new();
                let kind = object.get("type").and_then(Value::as_str).filter(|t| COMMAND_TYPES.contains(t))?;
                command.insert("type".into(), Value::String(kind.to_owned()));
                for key in COMMAND_NUMBERS {
                    if let Some(value) = object.get(key) {
                        command.insert(key.into(), check_number(value, None, None, false)?);
                    }
                }
                out.push(Value::Object(command));
            }
            Some(Value::Array(out))
        }
        Kind::Unknown => Some(v.clone()),
    }
}

/// Parse `params` against `fields`; the result holds the declared keys, in
/// declaration order, with defaults applied and absent optionals left out.
pub fn parse(params: &Value, fields: &[Field]) -> Result<Map<String, Value>, MethodError> {
    let object = params.as_object().ok_or_else(|| validation("params"))?;
    let mut out = Map::new();
    for f in fields {
        match object.get(f.key) {
            None => match f.req {
                Req::Required => return Err(validation("params")),
                Req::Optional => {}
                Req::DefaultBool(b) => {
                    out.insert(f.key.into(), Value::Bool(b));
                }
                Req::DefaultStr(s) => {
                    out.insert(f.key.into(), Value::String(s.into()));
                }
            },
            Some(v) => {
                let checked = check(f.kind, v).ok_or_else(|| validation("params"))?;
                out.insert(f.key.into(), checked);
            }
        }
    }
    Ok(out)
}
