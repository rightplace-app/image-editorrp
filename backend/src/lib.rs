//! `@rightplace/image-editor` methods in Rust (profile `portable-wasm-v1`).
//!
//! A port of the Node sidecar methods in `../src/methods/`. Since 0.3 they use
//! general host operations only (no `core.invoke`): images live in the
//! Resource's own folder (`root.rs`) and the image engine runs in this module
//! (`engine/`), see docs/proposals/2026-12-17-image-editor-wasm-processing.md.
//! `stageRenderedImageChunk`, `replaceMedia` and `syncContent` are unchanged.
//!
//! The Zod params schemas of the TypeScript dropped unknown keys before the
//! body ran and checked ranges, so the args here contain only the declared
//! keys and out-of-range values fail with `METHOD_VALIDATION_FAILED`.
//!
//! `commitChanges` is exported by the TypeScript module but is not declared
//! in `applet.json`, so it is not part of this module (the manifest check
//! refuses an undeclared export).

mod engine;
mod folder;
mod process;
mod root;
mod publish;
mod schema;
mod support;

use folder::{read_folder_image, write_folder_image};
use process::*;
use publish::{read_site_image, replace_media, sync_content};
use rp_applet_guest::{BytesParams, BytesValue, Ctx, MethodError};
use schema::string;
use serde_json::{json, Value};
use support::{prop, to_js_string, truthy, validation, R};

const APPLET_ID: &str = "@rightplace/image-editor";

rp_applet_guest::methods! {
    health => health,
    getResourceContext => get_resource_context,
    openImage => open_image,
    saveImage => save_image(bytes: "data"),
    saveImageWithDialog => save_image_with_dialog(bytes: "data"),
    importImage => import_image(bytes: "data"),
    importDrop => import_drop,
    pickImage => pick_image,
    announceContentChanged => announce_content_changed,
    replaceMedia => replace_media,
    syncContent => sync_content,
    readSiteImage => read_site_image,
    readFolderImage => read_folder_image,
    writeFolderImage => write_folder_image,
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

/// The image's bytes as base64. `path` is the image's path inside the
/// Resource's folder (`basePath` is accepted and ignored).
fn open_image(ctx: &Ctx, params: Value) -> R {
    let args = schema::parse(&params, &[string("path"), schema::opt_string("basePath")])?;
    let path = folder_path(args["path"].as_str().unwrap_or_default())?;
    let bytes = root::Root::open(ctx)?.read(&path)?;
    Ok(Value::String(support::base64_encode(&bytes)))
}

/// A path the page sends: inside the folder, or the older absolute form,
/// which only the "bring the image in" flow can open.
fn folder_path(path: &str) -> Result<String, MethodError> {
    if root::is_outside(path) {
        return Err(MethodError::new(process::OUTSIDE));
    }
    root::checked(path)
}

/// `saveImage`: write the edited image over its file in the Resource's
/// folder. `data` never becomes a `Value` array (48 bytes per element on
/// wasm32, over the 128 MiB module budget for a few MB): the export reads it
/// as one byte per element (`rp_applet_guest::run_bytes`).
fn save_image(ctx: &Ctx, params: BytesParams) -> R {
    let BytesParams { params, bytes: data } = params;
    let args = schema::parse(&params, &[string("path"), schema::opt_string("basePath")])?;
    drop(params);
    let bytes = bytes_from_value(data)?;
    let path = folder_path(args["path"].as_str().unwrap_or_default())?;
    root::Root::open(ctx)?.write(&path, &bytes)?;
    // z.null()
    Ok(Value::Null)
}

/// Copy an image into the Resource's folder and make it the Resource's
/// image. The name is kept, numbered when taken (`photo (2).jpg`).
fn import_bytes(ctx: &Ctx, name: &str, bytes: &[u8]) -> R {
    let root = root::Root::open(ctx)?;
    let clean: String = root::base_name(name).chars().filter(|c| !c.is_control() && *c != ':').collect();
    let clean = clean.trim();
    let clean = if clean.is_empty() || clean.starts_with('.') { "image.png".to_owned() } else { clean.to_owned() };
    let (stem, ext) = match clean.rfind('.') {
        Some(dot) if dot > 0 => (clean[..dot].to_owned(), clean[dot..].to_owned()),
        _ => (clean.clone(), String::new()),
    };
    let mut path = clean.clone();
    let mut n = 2;
    while root.exists(&path)? {
        path = format!("{stem} ({n}){ext}");
        n += 1;
    }
    root.create(&path, bytes)?;
    set_image_config(ctx, &path, name)?;
    Ok(json!({ "path": path, "name": path }))
}

/// `configJson.filePath` (inside the folder) and `sourceName` (what the user
/// opened), leaving every other key, `folderPath` included, as it is.
fn set_image_config(ctx: &Ctx, path: &str, source_name: &str) -> Result<(), MethodError> {
    let resource_id = ctx.resource_id.clone().ok_or_else(|| MethodError::new("This view has no Resource to keep the image in"))?;
    for _ in 0..3 {
        let current = ctx.op("resource.getConfigWithRevision", json!({ "resourceId": resource_id }))?;
        let set = ctx.op(
            "resource.compareAndSetConfig",
            json!({ "resourceId": resource_id, "expected": current["revision"], "partial": { "filePath": path, "sourceName": source_name } }),
        );
        if set.is_ok() {
            return Ok(());
        }
    }
    Err(MethodError::new("The image was copied, but the Resource could not be updated. Try again."))
}

fn import_image(ctx: &Ctx, params: BytesParams) -> R {
    let BytesParams { params, bytes: data } = params;
    let args = schema::parse(&params, &[string("name")])?;
    drop(params);
    let bytes = bytes_from_value(data)?;
    import_bytes(ctx, args["name"].as_str().unwrap_or_default(), &bytes)
}

fn is_image_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".tif", ".tiff", ".ico", ".rpimg"].iter().any(|ext| lower.ends_with(ext))
}

/// A desktop drop on the page: claim it, copy its first image into the
/// folder. `null` when the drop held no image.
fn import_drop(ctx: &Ctx, params: Value) -> R {
    let args = schema::parse(&params, &[string("receiptId")])?;
    let claimed = ctx.op("localFs.claimDrop", json!({ "receiptId": args["receiptId"] }))?;
    let files = claimed.get("files").and_then(Value::as_array).cloned().unwrap_or_default();
    let Some(file) = files.iter().find(|f| f["name"].as_str().or(f["path"].as_str()).is_some_and(is_image_name)) else {
        return Ok(Value::Null);
    };
    let name = file["name"].as_str().map(str::to_owned).unwrap_or_else(|| root::base_name(file["path"].as_str().unwrap_or("image")).to_owned());
    let bytes = root::read_lease(ctx, &file["leaseId"])?;
    import_bytes(ctx, &name, &bytes)
}

/// The system file picker (images only); the picked file is copied into the
/// folder. `null` when cancelled. Also how an older Resource whose image is
/// outside the folder brings it in.
fn pick_image(ctx: &Ctx, params: Value) -> R {
    schema::parse(&params, &[])?;
    let picked = ctx.op(
        "localFs.pickFile",
        json!({ "filters": [{ "name": "Images", "extensions": ["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "ico", "rpimg"] }] }),
    )?;
    if picked.is_null() {
        return Ok(Value::Null);
    }
    let name = picked["name"].as_str().map(str::to_owned).unwrap_or_else(|| root::base_name(picked["path"].as_str().unwrap_or("image")).to_owned());
    let bytes = root::read_lease(ctx, &picked["leaseId"])?;
    import_bytes(ctx, &name, &bytes)
}

/// `data`: a JSON array of byte values (as before) or, since 0.3, standard
/// base64 text, which is a quarter of the size on the wire.
fn bytes_from_value(data: Option<BytesValue>) -> Result<Vec<u8>, MethodError> {
    match data {
        Some(BytesValue::Array(items)) => items.try_into_bytes(|item| {
            let number = item.as_f64().ok_or_else(|| validation("params"))?;
            if number.fract() != 0.0 || !(0.0..=255.0).contains(&number) {
                return Err(MethodError::new("data must contain only integers from 0 to 255"));
            }
            Ok(number as u8)
        }),
        Some(BytesValue::Other(Value::String(text))) => base64::Engine::decode(&base64::engine::general_purpose::STANDARD, text)
            .map_err(|_| MethodError::new("data is not valid base64")),
        _ => Err(validation("params")),
    }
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
    process::notify_changed(ctx, args["resourceId"].as_str().unwrap_or_default())?;
    Ok(Value::Null)
}

fn get_resource_context(ctx: &Ctx, params: Value) -> R {
    let args = schema::parse(&params, &[string("resourceId"), schema::opt_string("projectId"), schema::opt_string("folderPath")])?;
    let resource_id = args["resourceId"].as_str().unwrap_or_default().to_owned();
    let mut lines: Vec<String> = vec!["# Image Editor".into(), String::new(), format!("- **Resource:** `{resource_id}`")];

    // A failed lookup degrades gracefully.
    if let Ok(row) = ctx.op("resources.get", json!({ "id": resource_id })) {
        if truthy(prop(&row, "name")) {
            lines.push(format!("- **Name:** {}", to_js_string(prop(&row, "name"))));
        }
    }
    let cfg = ctx.op("resource.getConfig", json!({ "resourceId": resource_id })).unwrap_or(Value::Null);
    let file_path = prop(&cfg, "filePath");
    if truthy(file_path) {
        lines.push(format!("- **File:** `{}`", to_js_string(file_path)));
        if let Some(path) = file_path.as_str() {
            if root::is_outside(path) {
                lines.push("- **Note:** the image is outside the Image Editor folder; open the Resource and bring it in before editing.".into());
            } else if let Ok(stat) = root::Root::open(ctx).and_then(|r| r.stat(path)) {
                if prop(&stat, "size").is_number() {
                    lines.push(format!("- **Size:** {} bytes", to_js_string(prop(&stat, "size"))));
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
