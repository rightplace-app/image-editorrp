//! The images of WordPress sites: read one from a site's media library, put the
//! edited one back in its place, and ask for the content sync that follows. Each
//! goes through the WordPress Applet, which owns the connection to the site.

use crate::schema::{self, field, opt_string, string, Field, Kind, Req};
use crate::support::{is_safe_integer, node_basename, null_read_message, num, prop, utf16_len, R};
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Map, Value};

/// Base64 of about 12 MB: a call carries at most 16 MiB.
const MAX_BASE64: usize = 16 * 1024 * 1024 - 64 * 1024;

fn err(message: &str) -> MethodError {
    MethodError::new(message)
}

fn op(ctx: &Ctx, name: &str, params: Value) -> R {
    Ok(ctx.op(name, params)?)
}

/// `selectWordPressResource`
fn select_word_press_resource(ctx: &Ctx, resource_id: &str) -> Result<(), MethodError> {
    if resource_id.is_empty() {
        return Err(err("A WordPress resource is required"));
    }
    let rows = op(ctx, "resources.listByType", json!({ "resourceType": "wordpress" }))?;
    let list = match &rows {
        Value::Array(list) => list,
        Value::Null => return Err(MethodError::new(null_read_message("some"))),
        _ => return Err(err("rows.some is not a function")),
    };
    let found = list.iter().any(|row| row.is_object() && prop(row, "id").as_str() == Some(resource_id));
    if found {
        Ok(())
    } else {
        Err(err("The selected WordPress resource is not available to this account"))
    }
}

/// `replaceMedia`: the edited image takes the place of the attachment's file; its id and address stay.
pub fn replace_media(ctx: &Ctx, params: Value) -> R {
    const FIELDS: &[Field] = &[
        string("resourceId"),
        schema::number("attachmentId"),
        string("filePath"),
        string("dataBase64"),
        opt_string("operationId"),
    ];
    // The page names the site `hostUuid`: the `resourceId` of its call is the Resource the call runs on.
    let mut params = params;
    if let Some(asked) = params.as_object_mut() {
        if let Some(site) = asked.remove("hostUuid") {
            asked.insert("resourceId".into(), site);
        }
    }
    let mut p = schema::parse(&params, FIELDS)?;
    drop(params);
    select_word_press_resource(ctx, p["resourceId"].as_str().unwrap_or_default())?;
    if !num(&p["attachmentId"]).is_some_and(|f| is_safe_integer(f) && f >= 1.0) {
        return Err(err("A positive attachment id is required"));
    }
    let file_name = node_basename(p["filePath"].as_str().unwrap_or_default());
    if file_name.is_empty()
        || file_name == "."
        || file_name == ".."
        || utf16_len(&file_name) > 255
        || file_name.chars().any(|c| c <= '\u{1f}' || c == '\u{7f}')
    {
        return Err(err("The edited image filename is invalid"));
    }
    let data = p.remove("dataBase64").unwrap_or(Value::Null);
    match data.as_str().map_or(0, str::len) {
        0 => return Err(err("The edited image is empty")),
        n if n > MAX_BASE64 => return Err(err("The edited image is over 12 MB. Make it smaller, or export it and upload it in WordPress.")),
        _ => {}
    }
    // Each save is its own replacement: the same picture can be saved again after another one.
    let operation_id = match p.remove("operationId") {
        Some(Value::String(given)) if !given.is_empty() => given,
        _ => format!("image-publish:{}", rp_applet_guest::now_ms()),
    };
    op(
        ctx,
        "methods.invoke",
        json!({
            "name": "@wiredwp.com/wp-core.replaceMediaBytes",
            "params": {
                "resourceId": p["resourceId"],
                "attachmentId": p["attachmentId"],
                "fileName": file_name,
                "data": data,
                "operationId": operation_id,
            }
        }),
    )
}

/// One part of an image of the site's media library, which the page opens ("Open in Image Editor").
/// The WordPress Applet reads it from the site's own origin; the page itself may not call another Applet.
pub fn read_site_image(ctx: &Ctx, params: Value) -> R {
    const FIELDS: &[Field] =
        &[string("hostUuid"), string("sourceUrl"), string("name"), string("operationId"), schema::ranged("offset", Some(0.0), None, true)];
    let mut p = schema::parse(&params, FIELDS)?;
    let site = p.remove("hostUuid").unwrap_or(Value::Null);
    select_word_press_resource(ctx, site.as_str().unwrap_or_default())?;
    p.insert("resourceId".into(), site);
    op(ctx, "methods.invoke", json!({ "name": "@wiredwp.com/wp-core.readMediaFile", "params": p }))
}

pub fn sync_content(ctx: &Ctx, params: Value) -> R {
    const FIELDS: &[Field] = &[string("hostUuid"), string("originTable"), field("fields", Kind::Unknown, Req::Optional)];
    let p = schema::parse(&params, FIELDS)?;
    let host_uuid = p["hostUuid"].as_str().unwrap_or_default().to_owned();
    select_word_press_resource(ctx, &host_uuid)?;
    let mut call = Map::new();
    call.insert("resourceId".into(), json!(host_uuid));
    call.insert("hostUuid".into(), json!(host_uuid));
    call.insert("originTable".into(), p["originTable"].clone());
    if let Some(fields) = p.get("fields") {
        call.insert("fields".into(), fields.clone());
    }
    op(ctx, "methods.invoke", json!({ "name": "@wiredwp.com/wp-core.wpContentSync", "params": call }))
}
