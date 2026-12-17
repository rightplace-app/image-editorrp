//! Reads an `ImageOperation` from JSON the way Core's
//! `#[serde(tag = "type", rename_all = "camelCase")]` derive did: the
//! variant from `type`, each field by its camelCase name or snake_case alias,
//! unknown fields ignored, `Option` fields absent or `null` as `None`,
//! `maintainAspectRatio` defaulting to `true` and `channel` to `"all"`.
//! Messages follow serde's wording.

use super::ops::{ImageOperation, PathCommand};
use serde_json::{Map, Value};

type R<T> = Result<T, String>;

struct Obj<'a>(&'a Map<String, Value>);

fn describe(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::Bool(b) => format!("boolean `{b}`"),
        Value::Number(n) if n.is_f64() => format!("floating point `{n}`"),
        Value::Number(n) => format!("integer `{n}`"),
        Value::String(s) => format!("string {s:?}"),
        Value::Array(_) => "sequence".into(),
        Value::Object(_) => "map".into(),
    }
}

fn invalid(v: &Value, expected: &str) -> String {
    format!("invalid type: {}, expected {expected}", describe(v))
}

impl<'a> Obj<'a> {
    fn get(&self, name: &str, alias: Option<&str>) -> Option<&'a Value> {
        self.0.get(name).or_else(|| alias.and_then(|a| self.0.get(a)))
    }
    fn req(&self, name: &str, alias: Option<&str>) -> R<&'a Value> {
        self.get(name, alias).ok_or_else(|| format!("missing field `{name}`"))
    }
    fn f64(&self, name: &str) -> R<f64> {
        self.f64_alias(name, None)
    }
    fn f64_alias(&self, name: &str, alias: Option<&str>) -> R<f64> {
        let v = self.req(name, alias)?;
        v.as_f64().ok_or_else(|| invalid(v, "f64"))
    }
    fn opt_f64(&self, name: &str, alias: Option<&str>) -> R<Option<f64>> {
        match self.get(name, alias) {
            None | Some(Value::Null) => Ok(None),
            Some(v) => v.as_f64().map(Some).ok_or_else(|| invalid(v, "f64")),
        }
    }
    fn u32(&self, name: &str) -> R<u32> {
        self.u32_alias(name, None)
    }
    fn u32_alias(&self, name: &str, alias: Option<&str>) -> R<u32> {
        let v = self.req(name, alias)?;
        match v.as_u64() {
            Some(n) if n <= u32::MAX as u64 => Ok(n as u32),
            Some(n) => Err(format!("invalid value: integer `{n}`, expected u32")),
            None if v.as_i64().is_some() => Err(format!("invalid value: {}, expected u32", describe(v))),
            None => Err(invalid(v, "u32")),
        }
    }
    fn string(&self, name: &str) -> R<String> {
        let v = self.req(name, None)?;
        v.as_str().map(str::to_owned).ok_or_else(|| invalid(v, "a string"))
    }
    fn opt_string(&self, name: &str, alias: Option<&str>) -> R<Option<String>> {
        match self.get(name, alias) {
            None | Some(Value::Null) => Ok(None),
            Some(v) => v.as_str().map(|s| Some(s.to_owned())).ok_or_else(|| invalid(v, "a string")),
        }
    }
    fn opt_bool(&self, name: &str) -> R<Option<bool>> {
        match self.get(name, None) {
            None | Some(Value::Null) => Ok(None),
            Some(v) => v.as_bool().map(Some).ok_or_else(|| invalid(v, "a boolean")),
        }
    }
    fn channel(&self) -> R<String> {
        match self.get("channel", None) {
            None => Ok("all".to_owned()),
            Some(v) => v.as_str().map(str::to_owned).ok_or_else(|| invalid(v, "a string")),
        }
    }
    fn fill(&self) -> R<Option<String>> {
        self.opt_string("fillColor", Some("fill_color"))
    }
    fn stroke(&self) -> R<Option<String>> {
        self.opt_string("strokeColor", Some("stroke_color"))
    }
    fn stroke_width(&self) -> R<Option<f64>> {
        self.opt_f64("strokeWidth", Some("stroke_width"))
    }
}

fn tagged<'a>(v: &'a Value, what: &str) -> R<(&'a str, Obj<'a>)> {
    let map = v.as_object().ok_or_else(|| invalid(v, &format!("internally tagged enum {what}")))?;
    let tag = map.get("type").ok_or_else(|| "missing field `type`".to_owned())?;
    let tag = tag.as_str().ok_or_else(|| invalid(tag, "variant identifier"))?;
    Ok((tag, Obj(map)))
}

const OPERATIONS: &[&str] = &[
    "rotate", "flipHorizontal", "flipVertical", "crop", "resize", "skew", "adjustBrightness", "adjustContrast",
    "adjustSaturation", "adjustExposure", "adjustHue", "adjustTemperature", "adjustHighlights", "adjustShadows",
    "adjustTint", "adjustLevels", "adjustVibrance", "adjustCurves", "sharpen", "blur", "noiseReduction", "grayscale",
    "sepia", "invert", "grain", "vignette", "fade", "pixelateRegion", "blurRegion", "drawRect", "drawEllipse",
    "drawLine", "drawPolygon", "drawStar", "drawPath", "drawArrow", "drawText",
];

fn unknown(tag: &str, expected: &[&str]) -> String {
    let list = expected.iter().map(|v| format!("`{v}`")).collect::<Vec<_>>().join(", ");
    format!("unknown variant `{tag}`, expected one of {list}")
}

pub fn operation(v: &Value) -> R<ImageOperation> {
    use ImageOperation as O;
    let (tag, o) = tagged(v, "ImageOperation")?;
    let amount = |o: &Obj| o.f64("amount");
    Ok(match tag {
        "rotate" => O::Rotate { angle: o.f64("angle")? },
        "flipHorizontal" => O::FlipHorizontal,
        "flipVertical" => O::FlipVertical,
        "crop" => O::Crop { x: o.u32("x")?, y: o.u32("y")?, width: o.u32("width")?, height: o.u32("height")? },
        "resize" => O::Resize {
            width: o.u32("width")?,
            height: o.u32("height")?,
            maintain_aspect_ratio: match o.get("maintainAspectRatio", Some("maintain_aspect_ratio")) {
                None => true,
                Some(v) => v.as_bool().ok_or_else(|| invalid(v, "a boolean"))?,
            },
        },
        "skew" => O::Skew { shear_x: o.f64_alias("shearX", Some("shear_x"))?, shear_y: o.f64_alias("shearY", Some("shear_y"))? },
        "adjustBrightness" => O::AdjustBrightness { amount: amount(&o)? },
        "adjustContrast" => O::AdjustContrast { amount: amount(&o)? },
        "adjustSaturation" => O::AdjustSaturation { amount: amount(&o)? },
        "adjustExposure" => O::AdjustExposure { amount: amount(&o)? },
        "adjustHue" => O::AdjustHue { degrees: o.f64("degrees")? },
        "adjustTemperature" => O::AdjustTemperature { amount: amount(&o)? },
        "adjustHighlights" => O::AdjustHighlights { amount: amount(&o)? },
        "adjustShadows" => O::AdjustShadows { amount: amount(&o)? },
        "adjustTint" => O::AdjustTint { amount: amount(&o)? },
        "adjustLevels" => O::AdjustLevels {
            black_point: o.f64_alias("blackPoint", Some("black_point"))?,
            white_point: o.f64_alias("whitePoint", Some("white_point"))?,
            gamma: o.f64("gamma")?,
            channel: o.channel()?,
        },
        "adjustVibrance" => O::AdjustVibrance { amount: amount(&o)? },
        "adjustCurves" => O::AdjustCurves { points: points(o.req("points", None)?)?, channel: o.channel()? },
        "sharpen" => O::Sharpen { amount: amount(&o)? },
        "blur" => O::Blur { amount: amount(&o)? },
        "noiseReduction" => O::NoiseReduction { amount: amount(&o)? },
        "grayscale" => O::Grayscale { amount: amount(&o)? },
        "sepia" => O::Sepia { amount: amount(&o)? },
        "invert" => O::Invert { amount: amount(&o)? },
        "grain" => O::Grain { amount: amount(&o)? },
        "vignette" => O::Vignette { amount: amount(&o)? },
        "fade" => O::Fade { amount: amount(&o)? },
        "pixelateRegion" => O::PixelateRegion {
            x: o.u32("x")?,
            y: o.u32("y")?,
            w: o.u32("w")?,
            h: o.u32("h")?,
            block_size: o.u32_alias("blockSize", Some("block_size"))?,
        },
        "blurRegion" => O::BlurRegion { x: o.u32("x")?, y: o.u32("y")?, w: o.u32("w")?, h: o.u32("h")?, strength: o.f64("strength")? },
        "drawRect" => O::DrawRect {
            x: o.f64("x")?,
            y: o.f64("y")?,
            width: o.f64("width")?,
            height: o.f64("height")?,
            corner_radius: o.opt_f64("cornerRadius", Some("corner_radius"))?,
            fill_color: o.fill()?,
            stroke_color: o.stroke()?,
            stroke_width: o.stroke_width()?,
        },
        "drawEllipse" => O::DrawEllipse {
            cx: o.f64("cx")?,
            cy: o.f64("cy")?,
            rx: o.f64("rx")?,
            ry: o.f64("ry")?,
            fill_color: o.fill()?,
            stroke_color: o.stroke()?,
            stroke_width: o.stroke_width()?,
        },
        "drawLine" => O::DrawLine {
            x1: o.f64("x1")?,
            y1: o.f64("y1")?,
            x2: o.f64("x2")?,
            y2: o.f64("y2")?,
            color: o.string("color")?,
            thickness: o.opt_f64("thickness", None)?,
            antialiased: o.opt_bool("antialiased")?,
        },
        "drawPolygon" => O::DrawPolygon {
            cx: o.f64("cx")?,
            cy: o.f64("cy")?,
            radius: o.f64("radius")?,
            sides: o.u32("sides")?,
            rotation: o.opt_f64("rotation", None)?,
            fill_color: o.fill()?,
            stroke_color: o.stroke()?,
            stroke_width: o.stroke_width()?,
        },
        "drawStar" => O::DrawStar {
            cx: o.f64("cx")?,
            cy: o.f64("cy")?,
            outer_radius: o.f64_alias("outerRadius", Some("outer_radius"))?,
            points: o.u32("points")?,
            inner_ratio: o.opt_f64("innerRatio", Some("inner_ratio"))?,
            rotation: o.opt_f64("rotation", None)?,
            fill_color: o.fill()?,
            stroke_color: o.stroke()?,
            stroke_width: o.stroke_width()?,
        },
        "drawPath" => O::DrawPath {
            commands: commands(o.req("commands", None)?)?,
            fill_color: o.fill()?,
            stroke_color: o.stroke()?,
            stroke_width: o.stroke_width()?,
        },
        "drawArrow" => O::DrawArrow {
            x1: o.f64("x1")?,
            y1: o.f64("y1")?,
            x2: o.f64("x2")?,
            y2: o.f64("y2")?,
            color: o.string("color")?,
            thickness: o.opt_f64("thickness", None)?,
            head_size: o.opt_f64("headSize", Some("head_size"))?,
        },
        "drawText" => O::DrawText {
            x: o.f64("x")?,
            y: o.f64("y")?,
            text: o.string("text")?,
            font_size: o.f64_alias("fontSize", Some("font_size"))?,
            color: o.string("color")?,
            opacity: o.opt_f64("opacity", None)?,
            alignment: o.opt_string("alignment", None)?,
        },
        other => return Err(unknown(other, OPERATIONS)),
    })
}

fn points(v: &Value) -> R<Vec<[f64; 2]>> {
    let items = v.as_array().ok_or_else(|| invalid(v, "a sequence"))?;
    items
        .iter()
        .map(|p| {
            let pair = p.as_array().ok_or_else(|| invalid(p, "an array of length 2"))?;
            if pair.len() != 2 {
                return Err(format!("invalid length {}, expected an array of length 2", pair.len()));
            }
            let x = pair[0].as_f64().ok_or_else(|| invalid(&pair[0], "f64"))?;
            let y = pair[1].as_f64().ok_or_else(|| invalid(&pair[1], "f64"))?;
            Ok([x, y])
        })
        .collect()
}

const PATH_COMMANDS: &[&str] = &["moveTo", "lineTo", "quadraticCurveTo", "cubicCurveTo", "arcTo", "closePath"];

fn commands(v: &Value) -> R<Vec<PathCommand>> {
    let items = v.as_array().ok_or_else(|| invalid(v, "a sequence"))?;
    items
        .iter()
        .map(|c| {
            use PathCommand as P;
            let (tag, o) = tagged(c, "PathCommand")?;
            Ok(match tag {
                "moveTo" => P::MoveTo { x: o.f64("x")?, y: o.f64("y")? },
                "lineTo" => P::LineTo { x: o.f64("x")?, y: o.f64("y")? },
                "quadraticCurveTo" => P::QuadraticCurveTo { cpx: o.f64("cpx")?, cpy: o.f64("cpy")?, x: o.f64("x")?, y: o.f64("y")? },
                "cubicCurveTo" => P::CubicCurveTo {
                    cp1x: o.f64("cp1x")?,
                    cp1y: o.f64("cp1y")?,
                    cp2x: o.f64("cp2x")?,
                    cp2y: o.f64("cp2y")?,
                    x: o.f64("x")?,
                    y: o.f64("y")?,
                },
                "arcTo" => P::ArcTo { rx: o.f64("rx")?, ry: o.f64("ry")?, x: o.f64("x")?, y: o.f64("y")? },
                "closePath" => P::ClosePath,
                other => return Err(unknown(other, PATH_COMMANDS)),
            })
        })
        .collect()
}
