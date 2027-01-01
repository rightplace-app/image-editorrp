//! An image of a Local Folder, opened from there ("Edit in Image Editor") and saved over its file.
//! The Local Folder Applet reads and writes it: it holds the person's grant for that folder, and
//! refuses a path outside it.

use crate::schema::{self, opt_string, string, Field};
use crate::support::{prop, R};
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Map, Value};

/// The largest file a folder reads or writes in one call.
const MAX_BASE64: usize = 8 * 1024 * 1024 / 3 * 4 + 4;

/// What the editor opens. The manifest asks the caller of these methods for the folder's permission
/// (`local_folder:*`), so the editor's own permission opens nothing here; and they reach pictures only.
const READS: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "avif", "ico", "tif", "tiff"];

fn extension(path: &str) -> String {
    let name = path.rsplit(['/', '\\']).next().unwrap_or_default();
    name.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase()).unwrap_or_default()
}

/// Whether the base64 text starts as a file of the kind its name says; the kinds the editor writes.
fn is_picture_of(ext: &str, data: &str) -> bool {
    match ext {
        "png" => data.starts_with("iVBORw0KGgo"),
        "jpg" | "jpeg" => data.starts_with("/9j/"),
        // "RIFF", four bytes of length, "WEBP": the fourth group of three bytes is "EBP".
        "webp" => data.starts_with("UklGR") && data.get(12..16) == Some("RUJQ"),
        _ => false,
    }
}

/// The call's own `resourceId` is the Resource the call runs on, so the folder comes as `hostUuid`.
fn target(ctx: &Ctx, p: &mut Map<String, Value>) -> Result<Map<String, Value>, MethodError> {
    let folder = p.remove("hostUuid").unwrap_or(Value::Null);
    // A folder open in a Local Folder tool tab is no Resource: Core answers for it, and only while that tab has it.
    let in_tool_tab = folder.as_str().is_some_and(|id| id.starts_with("tool:@rightplace/local-folder:"));
    let rows = if in_tool_tab { Value::Null } else { ctx.op("resources.listByType", json!({ "resourceType": "folder" }))? };
    let known = in_tool_tab || rows.as_array().is_some_and(|list| list.iter().any(|row| row.is_object() && folder.is_string() && *prop(row, "id") == folder));
    if !known {
        return Err(MethodError::new("The Local Folder of this image is not available to this account"));
    }
    let mut call = Map::new();
    call.insert("resourceId".into(), folder);
    call.insert("basePath".into(), p.remove("folder").unwrap_or(Value::Null));
    call.insert("path".into(), p.remove("path").unwrap_or(Value::Null));
    Ok(call)
}

pub fn read_folder_image(ctx: &Ctx, params: Value) -> R {
    const FIELDS: &[Field] = &[string("hostUuid"), string("folder"), string("path")];
    let mut p = schema::parse(&params, FIELDS)?;
    if !READS.contains(&extension(p["path"].as_str().unwrap_or_default()).as_str()) {
        return Err(MethodError::new("The Image Editor opens pictures only"));
    }
    let call = target(ctx, &mut p)?;
    Ok(ctx.op("methods.invoke", json!({ "name": "@rightplace/local-folder.readFileBase64", "params": call }))?)
}

pub fn write_folder_image(ctx: &Ctx, params: Value) -> R {
    const FIELDS: &[Field] = &[string("hostUuid"), string("folder"), string("path"), string("dataBase64"), opt_string("expectedSha256")];
    let mut p = schema::parse(&params, FIELDS)?;
    drop(params);
    let data = p.remove("dataBase64").unwrap_or(Value::Null);
    match data.as_str().map_or(0, str::len) {
        0 => return Err(MethodError::new("The edited image is empty")),
        n if n > MAX_BASE64 => return Err(MethodError::new("The edited image is over 8 MB. Make it smaller first.")),
        _ => {}
    }
    if !is_picture_of(&extension(p["path"].as_str().unwrap_or_default()), data.as_str().unwrap_or_default()) {
        return Err(MethodError::new("The Image Editor saves PNG, JPEG and WebP files, each under its own kind of name"));
    }
    let mut call = target(ctx, &mut p)?;
    call.insert("dataBase64".into(), data);
    if let Some(sha256) = p.remove("expectedSha256").filter(|v| v.is_string()) {
        call.insert("expectedSha256".into(), sha256);
    }
    ctx.op("methods.invoke", json!({ "name": "@rightplace/local-folder.writeFileBase64", "params": call }))?;
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_write_must_be_the_picture_its_name_says() {
        assert_eq!(extension("/a.b/c\\Photo.PNG"), "png");
        assert_eq!(extension("/a.png/Makefile"), "");
        assert!(is_picture_of("png", "iVBORw0KGgo="));
        assert!(is_picture_of("webp", "UklGRgECAwRXRUJQVlA4IA=="));
        assert!(!is_picture_of("png", "/9j/4AAQ"));
        assert!(!is_picture_of("webp", "UklGRgECAwRBVkkgVlA4IA=="));
        assert!(!is_picture_of("sh", "iVBORw0KGgo="));
    }
}
