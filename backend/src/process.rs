//! The image-processing methods: thin wrappers around `cmd_image_process`
//! (and `cmd_image_backup_manage`) that resolve the image file from the
//! Resource, run the command and tell other windows the content changed.
//! A port of `../src/methods/image-ops.ts`.

use crate::schema::{self, field, number, opt_bool, opt_number, opt_ranged, opt_string, ranged, string, Field, Kind, Req};
use crate::support::{invoke, null_read_message, path_basename, path_join, prop, truthy, validation, R};
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Map, Value};

struct ResourceInfo {
    file_path: String,
    resource_id: String,
    project_folder_path: Value,
    resource_folder_path: Value,
}

const RESOURCE_ID: Field = string("resourceId");
const FILE_PATH: Field = opt_string("filePath");

/// `config.<key>`: reading a property of a JSON `null` config is a TypeError.
fn config_prop<'a>(config: &'a Value, key: &str) -> Result<&'a Value, MethodError> {
    if config.is_null() {
        return Err(MethodError::new(null_read_message(key)));
    }
    Ok(prop(config, key))
}

fn resolve_resource_info(ctx: &Ctx, resource_id: &str, explicit_path: Option<&str>) -> Result<ResourceInfo, MethodError> {
    let res = invoke(ctx, "cmd_get_resource", json!({ "id": resource_id }))?;

    // `typeof res?.configJson === "string"` parses it; another truthy value is the config itself.
    let raw = prop(&res, "configJson");
    let config: Value = match raw {
        Value::String(text) => serde_json::from_str(text).unwrap_or_else(|_| json!({})),
        other if truthy(other) => other.clone(),
        _ => json!({}),
    };

    let mut file_path = explicit_path.unwrap_or("").to_owned();
    if file_path.is_empty() {
        let fp = config_prop(&config, "filePath")?;
        if !truthy(fp) {
            return Err(MethodError::new(format!("Resource {resource_id} has no filePath in configJson. Pass filePath explicitly.")));
        }
        let base = match config_prop(&config, "basePath")? {
            Value::Null => Value::String(String::new()),
            other => other.clone(),
        };
        // `fp.startsWith(...)` exists only on strings.
        let Some(fp_text) = fp.as_str() else {
            return Err(MethodError::new("fp.startsWith is not a function"));
        };
        let bytes = fp_text.as_bytes();
        let absolute = fp_text.starts_with('/')
            || fp_text.starts_with('\\')
            || (bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && (bytes[2] == b'\\' || bytes[2] == b'/'));
        file_path = if absolute {
            fp_text.to_owned()
        } else if truthy(&base) {
            path_join(&[base, fp.clone()])?
        } else {
            fp_text.to_owned()
        };
    }

    // The project folder is best effort.
    let mut project_folder_path = Value::Null;
    let project_id = prop(&res, "projectId");
    if truthy(project_id) {
        if let Ok(project) = invoke(ctx, "cmd_get_project", json!({ "id": project_id })) {
            let folder = prop(&project, "folderPath");
            if truthy(folder) {
                project_folder_path = folder.clone();
            }
        }
    }

    let folder = config_prop(&config, "folderPath")?;
    let resource_folder_path = if truthy(folder) { folder.clone() } else { Value::Null };

    Ok(ResourceInfo { file_path, resource_id: resource_id.to_owned(), project_folder_path, resource_folder_path })
}

fn build_backup_dir(info: &ResourceInfo) -> Result<String, MethodError> {
    if truthy(&info.project_folder_path) && truthy(&info.resource_folder_path) {
        return path_join(&[info.project_folder_path.clone(), info.resource_folder_path.clone(), json!(".originals")]);
    }
    if truthy(&info.project_folder_path) {
        return path_join(&[info.project_folder_path.clone(), json!("rightplace"), json!(".originals"), json!(info.resource_id)]);
    }
    Err(MethodError::new("Cannot determine backup directory: no project folder available"))
}

/// `imageProcessResultSchema`: `{ ok, width, height, format, outputPath }`.
fn check_process_result(result: &Value) -> R {
    let bad = || validation("returns");
    let object = result.as_object().ok_or_else(bad)?;
    let mut out = Map::new();
    for (key, ok) in [
        ("ok", object.get("ok").is_some_and(Value::is_boolean)),
        ("width", object.get("width").is_some_and(Value::is_number)),
        ("height", object.get("height").is_some_and(Value::is_number)),
        ("format", object.get("format").is_some_and(Value::is_string)),
        ("outputPath", object.get("outputPath").is_some_and(Value::is_string)),
    ] {
        if !ok {
            return Err(bad());
        }
        out.insert(key.into(), object[key].clone());
    }
    Ok(Value::Object(out))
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

    let info = resolve_resource_info(ctx, &resource_id, explicit)?;
    let backup_dir = build_backup_dir(&info)?;
    let result = invoke(
        ctx,
        "cmd_image_process",
        json!({ "inputPath": info.file_path, "outputPath": info.file_path, "operation": operation, "backupDir": backup_dir }),
    )?;
    invoke(ctx, "cmd_notify_resource_content_changed", json!({ "resourceId": resource_id }))?;
    check_process_result(&result)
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

fn restore_args(ctx: &Ctx, params: &Value) -> Result<(String, String, String), MethodError> {
    let parsed = schema::parse(params, &[RESOURCE_ID, FILE_PATH])?;
    let resource_id = parsed["resourceId"].as_str().unwrap_or_default().to_owned();
    let info = resolve_resource_info(ctx, &resource_id, parsed.get("filePath").and_then(Value::as_str))?;
    let backup_dir = build_backup_dir(&info)?;
    let filename = path_basename(&info.file_path, &info.file_path);
    Ok((resource_id, format!("{backup_dir}/{filename}"), info.file_path))
}

pub fn restore_original(ctx: &Ctx, params: Value) -> R {
    let (resource_id, backup_path, target_path) = restore_args(ctx, &params)?;
    let result = invoke(ctx, "cmd_image_backup_manage", json!({ "action": "restore", "backupPath": backup_path, "targetPath": target_path }))?;
    invoke(ctx, "cmd_notify_resource_content_changed", json!({ "resourceId": resource_id }))?;
    // z.object({ ok: z.boolean(), restoredTo: z.string() })
    let object = result.as_object().ok_or_else(|| validation("returns"))?;
    match (object.get("ok"), object.get("restoredTo")) {
        (Some(ok @ Value::Bool(_)), Some(restored @ Value::String(_))) => Ok(json!({ "ok": ok, "restoredTo": restored })),
        _ => Err(validation("returns")),
    }
}
