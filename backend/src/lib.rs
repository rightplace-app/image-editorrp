//! `@rightplace/image-editor` methods in Rust (profile `portable-wasm-v1`).
//!
//! A port of the Node sidecar methods in `../src/methods/`. 43 methods ran in
//! the shared sidecar realm: every Tauri command they reached with
//! `ctx.invoke(cmd, args)` goes through the `core.invoke` command bridge
//! (desktop-design.md section 23.1) with the same args object; the commands
//! are declared in `applet.json` `portable.commands`. The three isolated
//! methods (`stageRenderedImageChunk`, `replaceMedia`, `syncContent`) use the
//! host operations their `ctx.sdk.*` calls went through.
//!
//! The Zod params schemas of the TypeScript dropped unknown keys before the
//! body ran and checked ranges, so the args here contain only the declared
//! keys and out-of-range values fail with `METHOD_VALIDATION_FAILED`.
//!
//! `commitChanges` is exported by the TypeScript module but is not declared
//! in `applet.json`, so it is not part of this module (the manifest check
//! refuses an undeclared export).

mod engine;
mod process;
mod publish;
mod schema;
mod support;

use process::*;
use publish::{replace_media, stage_rendered_image_chunk, sync_content};
use rp_applet_guest::{BytesParams, BytesValue, Ctx, MethodError};
use schema::string;
use serde_json::{json, Value};
use support::{invoke, prop, to_js_string, truthy, validation, R};

const APPLET_ID: &str = "@rightplace/image-editor";

rp_applet_guest::methods! {
    health => health,
    getResourceContext => get_resource_context,
    openImage => open_image,
    saveImage => save_image(bytes: "data"),
    saveImageWithDialog => save_image_with_dialog(bytes: "data"),
    announceContentChanged => announce_content_changed,
    replaceMedia => replace_media,
    stageRenderedImageChunk => stage_rendered_image_chunk,
    syncContent => sync_content,
    rotate => op_rotate,
    flipHorizontal => op_flip_horizontal,
    flipVertical => op_flip_vertical,
    crop => op_crop,
    resize => op_resize,
    skew => op_skew,
    adjustBrightness => op_adjust_brightness,
    adjustContrast => op_adjust_contrast,
    adjustSaturation => op_adjust_saturation,
    adjustExposure => op_adjust_exposure,
    adjustHue => op_adjust_hue,
    adjustTemperature => op_adjust_temperature,
    adjustHighlights => op_adjust_highlights,
    adjustShadows => op_adjust_shadows,
    adjustTint => op_adjust_tint,
    adjustLevels => op_adjust_levels,
    adjustVibrance => op_adjust_vibrance,
    adjustCurves => op_adjust_curves,
    sharpen => op_sharpen,
    blur => op_blur,
    noiseReduction => op_noise_reduction,
    grayscale => op_grayscale,
    sepia => op_sepia,
    invert => op_invert,
    grain => op_grain,
    vignette => op_vignette,
    fade => op_fade,
    pixelateRegion => op_pixelate_region,
    blurRegion => op_blur_region,
    drawRect => op_draw_rect,
    drawEllipse => op_draw_ellipse,
    drawLine => op_draw_line,
    drawPolygon => op_draw_polygon,
    drawStar => op_draw_star,
    drawPath => op_draw_path,
    drawArrow => op_draw_arrow,
    drawText => op_draw_text,
    restoreOriginal => restore_original,
}

fn health(ctx: &Ctx, params: Value) -> R {
    schema::parse(&params, &[])?;
    support::health(ctx, APPLET_ID)
}

fn open_image(ctx: &Ctx, params: Value) -> R {
    let args = schema::parse(&params, &[string("path"), string("basePath")])?;
    let result = invoke(ctx, "cmd_fs_read_file_base64", Value::Object(args))?;
    // z.string()
    if result.is_string() {
        Ok(result)
    } else {
        Err(validation("returns"))
    }
}

/// `saveImage`: the bytes used to travel as a JSON number array inside
/// `core.invoke("cmd_fs_write_binary")`, which the 12 MiB request limit
/// refuses above about 3.4 MB. They are staged as an artifact instead
/// (begin, append in chunks, commit) and Core writes the committed artifact
/// with `cmd_fs_write_binary` itself (`files.writeArtifactToPath`), so the
/// command's write check and directory creation still apply.
///
/// `data` never becomes a `Value` array (48 bytes per element on wasm32,
/// over the 128 MiB module budget for a few MB): the export reads it as one
/// byte per element (`rp_applet_guest::run_bytes`, desktop-design.md
/// §23.3.9).
fn save_image(ctx: &Ctx, params: BytesParams) -> R {
    let BytesParams { params, bytes: data } = params;
    let args = schema::parse(&params, &[string("path"), string("basePath")])?;
    drop(params);
    // z.array(z.number()), element by element in array order; an integer
    // from 0 to 255 passes without a call.
    let Some(BytesValue::Array(items)) = data else { return Err(validation("params")) };
    let bytes = items.try_into_bytes(|item| {
        let number = item.as_f64().ok_or_else(|| validation("params"))?;
        if number.fract() != 0.0 || !(0.0..=255.0).contains(&number) {
            return Err(MethodError::new("data must contain only integers from 0 to 255"));
        }
        Ok(number as u8)
    })?;
    let path = args["path"].as_str().unwrap_or_default();
    let name = support::node_basename(path);
    let file_name = if name.is_empty() || name.chars().count() > 255 { "image".to_owned() } else { name };
    let operation_id = format!("image-save:{}", rp_applet_guest::uuid_v4());
    let artifact = publish::stage_bytes(ctx, &operation_id, &file_name, &bytes)?;
    let artifact_id = artifact.get("artifactId").and_then(Value::as_str).ok_or_else(|| MethodError::new("Cannot read properties of undefined (reading 'artifactId')"))?;
    ctx.op("files.writeArtifactToPath", json!({ "artifactId": artifact_id, "path": args["path"], "basePath": args["basePath"] }))?;
    // z.null()
    Ok(Value::Null)
}

fn bytes_from_value(data: Option<BytesValue>) -> Result<Vec<u8>, MethodError> {
    let Some(BytesValue::Array(items)) = data else { return Err(validation("params")) };
    items.try_into_bytes(|item| {
        let number = item.as_f64().ok_or_else(|| validation("params"))?;
        if number.fract() != 0.0 || !(0.0..=255.0).contains(&number) {
            return Err(MethodError::new("data must contain only integers from 0 to 255"));
        }
        Ok(number as u8)
    })
}

fn parent_dir(path: &str) -> String {
    match path.rfind(['/', '\\']) {
        Some(0) => path[..1].to_owned(),
        Some(index) if index == 2 && path.as_bytes().get(1) == Some(&b':') => path[..3].to_owned(),
        Some(index) => path[..index].to_owned(),
        None => String::new(),
    }
}

/// Save dialog plus write of the image bytes there through the system file
/// lease of this invocation. Returns { path, name } or null when cancelled.
fn save_image_with_dialog(ctx: &Ctx, params: BytesParams) -> R {
    let BytesParams { params, bytes: data } = params;
    let filters = params.get("filters").filter(|value| value.is_array()).cloned();
    let mut request = serde_json::Map::new();
    if let Some(name) = params.get("defaultFileName").and_then(Value::as_str) {
        request.insert("defaultFileName".into(), Value::String(name.to_owned()));
    }
    if let Some(directory) = params.get("defaultDirectory").and_then(Value::as_str) {
        request.insert("defaultDirectory".into(), Value::String(directory.to_owned()));
    }
    if let Some(filters) = filters {
        request.insert("filters".into(), filters);
    }
    let bytes = bytes_from_value(data)?;
    let picked = ctx.op("localFs.saveFile", Value::Object(request))?;
    if picked.is_null() {
        return Ok(Value::Null);
    }
    let lease = picked.get("leaseId").and_then(Value::as_str).ok_or_else(|| MethodError::new("The chosen file has no lease"))?.to_owned();
    let path = picked.get("path").and_then(Value::as_str).ok_or_else(|| MethodError::new("The chosen file has no path"))?.to_owned();
    let name = picked.get("name").cloned().unwrap_or(Value::Null);
    let parent = parent_dir(&path);
    let opened = ctx.op("localFs.beginWrite", json!({ "leaseId": lease, "path": path, "basePath": parent, "overwrite": true }))?;
    let session = opened.get("sessionId").and_then(Value::as_str).ok_or_else(|| MethodError::new("File save could not start"))?.to_owned();
    let written = (|| -> Result<(), MethodError> {
        const CHUNK: usize = 512 * 1024;
        for piece in bytes.chunks(CHUNK) {
            ctx.op("localFs.appendBytes", json!({ "sessionId": session, "bytes": piece }))?;
        }
        ctx.op("localFs.commitWrite", json!({ "sessionId": session }))?;
        Ok(())
    })();
    if let Err(error) = written {
        let _ = ctx.op("localFs.abortWrite", json!({ "sessionId": session }));
        return Err(error);
    }
    Ok(json!({ "path": path, "name": name }))
}

fn announce_content_changed(ctx: &Ctx, params: Value) -> R {
    let args = schema::parse(&params, &[string("resourceId")])?;
    let result = invoke(ctx, "cmd_notify_resource_content_changed", Value::Object(args))?;
    if result.is_null() {
        Ok(result)
    } else {
        Err(validation("returns"))
    }
}

fn get_resource_context(ctx: &Ctx, params: Value) -> R {
    let args = schema::parse(&params, &[string("resourceId"), schema::opt_string("projectId"), schema::opt_string("folderPath")])?;
    let resource_id = args["resourceId"].as_str().unwrap_or_default().to_owned();
    let mut lines: Vec<String> = vec!["# Image Editor".into(), String::new(), format!("- **Resource:** `{resource_id}`")];

    let mut resource_name: Option<Value> = None;
    let mut cfg = Value::Null;
    // A failed lookup degrades gracefully.
    if let Ok(row) = invoke(ctx, "cmd_get_resource", json!({ "id": resource_id })) {
        if truthy(prop(&row, "name")) {
            resource_name = Some(prop(&row, "name").clone());
        }
        let config = prop(&row, "configJson");
        if truthy(config) {
            cfg = serde_json::from_str(&to_js_string(config)).unwrap_or(Value::Null);
        }
    }

    if let Some(name) = &resource_name {
        lines.push(format!("- **Name:** {}", to_js_string(name)));
    }
    let file_path = prop(&cfg, "filePath");
    if truthy(file_path) {
        lines.push(format!("- **File:** `{}`", to_js_string(file_path)));
        if truthy(prop(&cfg, "format")) {
            lines.push(format!("- **Format:** {}", to_js_string(prop(&cfg, "format"))));
        }
        if truthy(prop(&cfg, "width")) && truthy(prop(&cfg, "height")) {
            lines.push(format!("- **Dimensions:** {} x {}", to_js_string(prop(&cfg, "width")), to_js_string(prop(&cfg, "height"))));
        }
        // Stat the file for its size; any failure is ignored (a non-string path
        // fails on `lastIndexOf` in the TypeScript).
        if let Some(path) = file_path.as_str() {
            let last_sep = path.rfind(['/', '\\']);
            if let Some(index) = last_sep.filter(|i| *i > 0) {
                if let Ok(stat) = invoke(ctx, "cmd_fs_stat", json!({ "path": path, "basePath": &path[..index] })) {
                    if prop(&stat, "size").is_number() {
                        lines.push(format!("- **Size:** {} bytes", to_js_string(prop(&stat, "size"))));
                    }
                }
            }
        }
    } else {
        lines.push("- **File:** _(no image loaded)_".into());
    }

    Ok(json!({ "markdown": format!("{}\n", lines.join("\n")) }))
}

#[cfg(test)]
mod tests;
