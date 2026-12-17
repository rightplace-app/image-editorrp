//! The image-processing methods (agent tools): each reads the Resource's
//! image from its folder, keeps the first copy under `.originals/`, runs the
//! image engine in this module and writes the result back
//! (docs/proposals/2026-12-17-image-editor-wasm-processing.md, 8.2).
//! Parameters and results are those of the TypeScript `image-ops.ts`;
//! `outputPath` is now the image's path inside the folder.

use crate::engine;
use crate::root::{self, Root, ORIGINALS};
use crate::schema::{self, field, number, opt_bool, opt_number, opt_ranged, opt_string, ranged, string, Field, Kind, Req};
use crate::support::R;
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Map, Value};

const RESOURCE_ID: Field = string("resourceId");
const FILE_PATH: Field = opt_string("filePath");

/// The message for a Resource made before images moved into its folder.
pub const OUTSIDE: &str = "This image is outside the Image Editor folder. Open the Resource in the editor and bring the image in first.";

/// The image a method works on: `filePath` (inside the folder) when given,
/// else the Resource's `configJson.filePath`.
pub fn image_path(ctx: &Ctx, resource_id: &str, explicit: Option<&str>) -> Result<String, MethodError> {
    if let Some(path) = explicit.filter(|p| !p.is_empty()) {
        if root::is_outside(path) {
            return Err(MethodError::invalid(OUTSIDE));
        }
        return root::checked(path);
    }
    let config = ctx.op("resource.getConfig", json!({ "resourceId": resource_id }))?;
    match config.get("filePath") {
        Some(Value::String(path)) if !path.is_empty() => {
            if root::is_outside(path) {
                Err(MethodError::new(OUTSIDE))
            } else {
                root::checked(path)
            }
        }
        _ => Err(MethodError::new(format!(
            "Resource {resource_id} has no image yet. Open an image in the editor, or pass filePath (a path inside the Image Editor folder)."
        ))),
    }
}

pub fn backup_path(path: &str) -> String {
    format!("{ORIGINALS}/{}", root::base_name(path))
}

/// `cmd_image_process`: back up the first copy, decode, apply, encode, write.
fn run_operation(ctx: &Ctx, path: &str, operation: Value) -> R {
    let root = Root::open(ctx)?;
    let input = root.read(path)?;
    let backup = backup_path(path);
    if !root.exists(&backup)? {
        root.create(&backup, &input)?;
    }
    let operation = engine::parse::operation(&operation).map_err(MethodError::new)?;
    let out = engine::process(input, path, path, &operation).map_err(MethodError::new)?;
    root.write(path, &out.bytes)?;
    Ok(json!({ "ok": true, "width": out.width, "height": out.height, "format": out.format, "outputPath": path }))
}

fn process(ctx: &Ctx, params: Value, kind: &str, fields: &[Field]) -> R {
    let mut all = vec![RESOURCE_ID];
    all.extend_from_slice(fields);
    all.push(FILE_PATH);
    let parsed = schema::parse(&params, &all)?;
    let resource_id = parsed["resourceId"].as_str().unwrap_or_default().to_owned();
    let explicit = parsed.get("filePath").and_then(Value::as_str);

    let mut operation = Map::new();
    operation.insert("type".into(), Value::String(kind.to_owned()));
    for f in fields {
        if let Some(v) = parsed.get(f.key) {
            operation.insert(f.key.into(), v.clone());
        }
    }

    let path = image_path(ctx, &resource_id, explicit)?;
    let result = run_operation(ctx, &path, Value::Object(operation))?;
    notify_changed(ctx, &resource_id)?;
    Ok(result)
}

macro_rules! image_methods {
    ($($handler:ident, $verb:literal, [$($f:expr),*];)*) => {
        $(
            pub fn $handler(ctx: &Ctx, params: Value) -> R {
                const FIELDS: &[Field] = &[$($f),*];
                process(ctx, params, $verb, FIELDS)
            }
        )*
    };
}

image_methods! {
    op_adjust_brightness, "adjustBrightness", [ranged("amount", Some(-100.0), Some(100.0), false)];
    op_adjust_contrast, "adjustContrast", [ranged("amount", Some(-100.0), Some(100.0), false)];
    op_adjust_curves, "adjustCurves", [field("points", Kind::Points, Req::Required), field("channel", Kind::Enum(&["all", "r", "g", "b"]), Req::DefaultStr("all"))];
    op_adjust_exposure, "adjustExposure", [ranged("amount", Some(-100.0), Some(100.0), false)];
    op_adjust_highlights, "adjustHighlights", [ranged("amount", Some(-100.0), Some(100.0), false)];
    op_adjust_hue, "adjustHue", [ranged("degrees", Some(-180.0), Some(180.0), false)];
    op_adjust_levels, "adjustLevels", [ranged("blackPoint", Some(0.0), Some(255.0), false), ranged("whitePoint", Some(0.0), Some(255.0), false), ranged("gamma", Some(0.1), Some(3.0), false), field("channel", Kind::Enum(&["all", "r", "g", "b"]), Req::DefaultStr("all"))];
    op_adjust_saturation, "adjustSaturation", [ranged("amount", Some(-100.0), Some(100.0), false)];
    op_adjust_shadows, "adjustShadows", [ranged("amount", Some(-100.0), Some(100.0), false)];
    op_adjust_temperature, "adjustTemperature", [ranged("amount", Some(-100.0), Some(100.0), false)];
    op_adjust_tint, "adjustTint", [ranged("amount", Some(-100.0), Some(100.0), false)];
    op_adjust_vibrance, "adjustVibrance", [ranged("amount", Some(-100.0), Some(100.0), false)];
    op_blur, "blur", [ranged("amount", Some(0.0), Some(100.0), false)];
    op_blur_region, "blurRegion", [ranged("x", Some(0.0), None, true), ranged("y", Some(0.0), None, true), ranged("w", Some(1.0), None, true), ranged("h", Some(1.0), None, true), ranged("strength", Some(0.0), Some(100.0), false)];
    op_crop, "crop", [ranged("x", Some(0.0), None, true), ranged("y", Some(0.0), None, true), ranged("width", Some(1.0), None, true), ranged("height", Some(1.0), None, true)];
    op_draw_arrow, "drawArrow", [number("x1"), number("y1"), number("x2"), number("y2"), string("color"), opt_ranged("thickness", Some(0.0), None, false), opt_ranged("headSize", Some(0.0), None, false)];
    op_draw_ellipse, "drawEllipse", [number("cx"), number("cy"), ranged("rx", Some(1.0), None, false), ranged("ry", Some(1.0), None, false), opt_string("fillColor"), opt_string("strokeColor"), opt_ranged("strokeWidth", Some(0.0), None, false)];
    op_draw_line, "drawLine", [number("x1"), number("y1"), number("x2"), number("y2"), string("color"), opt_ranged("thickness", Some(0.0), None, false), opt_bool("antialiased")];
    op_draw_path, "drawPath", [field("commands", Kind::Commands, Req::Required), opt_string("fillColor"), opt_string("strokeColor"), opt_ranged("strokeWidth", Some(0.0), None, false)];
    op_draw_polygon, "drawPolygon", [number("cx"), number("cy"), ranged("radius", Some(1.0), None, false), ranged("sides", Some(3.0), None, true), opt_number("rotation"), opt_string("fillColor"), opt_string("strokeColor"), opt_ranged("strokeWidth", Some(0.0), None, false)];
    op_draw_rect, "drawRect", [number("x"), number("y"), ranged("width", Some(1.0), None, false), ranged("height", Some(1.0), None, false), opt_ranged("cornerRadius", Some(0.0), None, false), opt_string("fillColor"), opt_string("strokeColor"), opt_ranged("strokeWidth", Some(0.0), None, false)];
    op_draw_star, "drawStar", [number("cx"), number("cy"), ranged("outerRadius", Some(1.0), None, false), ranged("points", Some(2.0), None, true), opt_ranged("innerRatio", Some(0.01), Some(0.99), false), opt_number("rotation"), opt_string("fillColor"), opt_string("strokeColor"), opt_ranged("strokeWidth", Some(0.0), None, false)];
    op_draw_text, "drawText", [number("x"), number("y"), string("text"), ranged("fontSize", Some(8.0), None, false), string("color"), opt_ranged("opacity", Some(0.0), Some(1.0), false), field("alignment", Kind::Enum(&["left", "center", "right"]), Req::Optional)];
    op_fade, "fade", [ranged("amount", Some(0.0), Some(100.0), false)];
    op_flip_horizontal, "flipHorizontal", [];
    op_flip_vertical, "flipVertical", [];
    op_grain, "grain", [ranged("amount", Some(0.0), Some(100.0), false)];
    op_grayscale, "grayscale", [ranged("amount", Some(0.0), Some(100.0), false)];
    op_invert, "invert", [ranged("amount", Some(0.0), Some(100.0), false)];
    op_noise_reduction, "noiseReduction", [ranged("amount", Some(0.0), Some(100.0), false)];
    op_pixelate_region, "pixelateRegion", [ranged("x", Some(0.0), None, true), ranged("y", Some(0.0), None, true), ranged("w", Some(1.0), None, true), ranged("h", Some(1.0), None, true), ranged("blockSize", Some(2.0), Some(100.0), true)];
    op_resize, "resize", [ranged("width", Some(1.0), None, true), ranged("height", Some(1.0), None, true), field("maintainAspectRatio", Kind::Bool, Req::DefaultBool(true))];
    op_rotate, "rotate", [number("angle")];
    op_sepia, "sepia", [ranged("amount", Some(0.0), Some(100.0), false)];
    op_sharpen, "sharpen", [ranged("amount", Some(0.0), Some(100.0), false)];
    op_skew, "skew", [ranged("shearX", Some(-0.5), Some(0.5), false), ranged("shearY", Some(-0.5), Some(0.5), false)];
    op_vignette, "vignette", [ranged("amount", Some(0.0), Some(100.0), false)];
}

pub fn restore_original(ctx: &Ctx, params: Value) -> R {
    let parsed = schema::parse(&params, &[RESOURCE_ID, FILE_PATH])?;
    let resource_id = parsed["resourceId"].as_str().unwrap_or_default();
    let path = image_path(ctx, resource_id, parsed.get("filePath").and_then(Value::as_str))?;
    let backup = backup_path(&path);
    let root = Root::open(ctx)?;
    if !root.exists(&backup)? {
        return Err(MethodError::new(format!("No backup found at '{backup}'")));
    }
    let bytes = root.read(&backup)?;
    root.write(&path, &bytes)?;
    notify_changed(ctx, resource_id)?;
    Ok(json!({ "ok": true, "restoredTo": path }))
}

/// Tell open views that the Resource's content changed. Core takes the notice
/// only through a native binding of this invocation (as Canvas sends it).
pub fn notify_changed(ctx: &Ctx, resource_id: &str) -> Result<(), MethodError> {
    let binding = ctx.op("session.bindCurrent", json!({}))?;
    let binding_ref = binding
        .get("bindingRef")
        .cloned()
        .ok_or_else(|| MethodError::new("RightPlace did not bind this call"))?;
    ctx.op("resource.notifyContentChanged", json!({ "resourceId": resource_id, "bindingRef": binding_ref }))?;
    Ok(())
}
