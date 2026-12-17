//! The three methods that ran in the isolated realm: the chunked staging of a
//! rendered image, publishing it to a WordPress attachment, and the
//! post-publish content sync. A port of `../src/methods/host-ops.ts`; every
//! `ctx.sdk.*` call is the host operation `host-ctx.ts` sent (without the
//! `appletId`/`manifestId` it adds), and `files.stageBytes` is composed here
//! from its begin, append and commit operations.

use crate::schema::{self, bounded_string, field, opt_string, ranged, string, Field, Kind, Req};
use crate::support::{
    base64_encode, decode_bounded_base64, is_safe_integer, node_basename, null_read_message, num, prop, sha256_hex, to_js_string,
    truthy, utf16_len, validation, R,
};
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Map, Value};

const MAX_SAFE: f64 = 9_007_199_254_740_991.0;
const MAX_ARTIFACT_CHUNK_BYTES: usize = 1024 * 1024;
const IMAGE_PUBLISHING_NAMESPACE: &str = "image_editor_publish";

fn err(message: &str) -> MethodError {
    MethodError::new(message)
}

/// `value.<key>` where `value` is an operation result: a property read on `null` is a TypeError.
fn get<'a>(v: &'a Value, key: &str) -> Result<&'a Value, MethodError> {
    if v.is_null() {
        return Err(MethodError::new(null_read_message(key)));
    }
    Ok(prop(v, key))
}

fn op(ctx: &Ctx, name: &str, params: Value) -> R {
    Ok(ctx.op(name, params)?)
}

/// `{ artifactId, operationId, fileName, byteLength, contentDigest }` of the returns schema.
fn artifact_summary(artifact: &Value) -> R {
    let object = artifact.as_object().ok_or_else(|| validation("returns"))?;
    let mut out = Map::new();
    for (key, ok) in [
        ("artifactId", object.get("artifactId").is_some_and(Value::is_string)),
        ("operationId", object.get("operationId").is_some_and(Value::is_string)),
        ("fileName", object.get("fileName").is_some_and(Value::is_string)),
        ("byteLength", object.get("byteLength").is_some_and(Value::is_number)),
        ("contentDigest", object.get("contentDigest").is_some_and(Value::is_string)),
    ] {
        if !ok {
            return Err(validation("returns"));
        }
        out.insert(key.into(), object[key].clone());
    }
    Ok(Value::Object(out))
}

/// The returns schema of `stageRenderedImageChunk`.
fn chunk_result(artifact_id: &Value, bytes_written: &Value, complete: bool, artifact: Option<&Value>) -> R {
    let int_ok = num(bytes_written).is_some_and(|f| f >= 0.0 && f.fract() == 0.0);
    if !artifact_id.is_string() || !int_ok {
        return Err(validation("returns"));
    }
    let mut out = Map::new();
    out.insert("artifactId".into(), artifact_id.clone());
    out.insert("bytesWritten".into(), bytes_written.clone());
    out.insert("complete".into(), Value::Bool(complete));
    if let Some(artifact) = artifact {
        out.insert("artifact".into(), artifact_summary(artifact)?);
    }
    Ok(Value::Object(out))
}

pub fn stage_rendered_image_chunk(ctx: &Ctx, params: Value) -> R {
    const FIELDS: &[Field] = &[
        bounded_string("operationId", 1, 128),
        bounded_string("fileName", 1, 255),
        ranged("byteLength", Some(0.0), Some(MAX_SAFE), true),
        field("contentDigest", Kind::Hex64, Req::Required),
        ranged("offset", Some(0.0), Some(MAX_SAFE), true),
        string("dataBase64"),
    ];
    let p = schema::parse(&params, FIELDS)?;
    let byte_length = num(&p["byteLength"]).unwrap_or(0.0);
    let offset = num(&p["offset"]).unwrap_or(0.0);

    let bytes = decode_bounded_base64(p["dataBase64"].as_str().unwrap_or_default())?;
    let chunk = bytes.len() as f64;
    if bytes.len() > MAX_ARTIFACT_CHUNK_BYTES || offset + chunk > byte_length {
        return Err(err("Rendered image chunk exceeds its declared bounds"));
    }
    if byte_length == 0.0 && (offset != 0.0 || chunk != 0.0) {
        return Err(err("Empty image publication must use one empty chunk at offset zero"));
    }
    let opened = op(
        ctx,
        "files.beginArtifact",
        json!({ "operationId": p["operationId"], "fileName": p["fileName"], "byteLength": p["byteLength"], "contentDigest": p["contentDigest"] }),
    )?;
    let opened_written = num(get(&opened, "bytesWritten")?);
    if opened_written.is_some_and(|w| w > byte_length || offset > w) {
        return Err(err("Rendered image chunk is ahead of the native receipt"));
    }
    let acknowledged = if !bytes.is_empty() && opened_written.is_some_and(|w| w < byte_length) {
        let reply = op(
            ctx,
            "files.appendArtifact",
            json!({ "writeSessionId": get(&opened, "writeSessionId")?, "offset": p["offset"], "dataBase64": p["dataBase64"] }),
        )?;
        get(&reply, "bytesWritten")?.clone()
    } else {
        get(&opened, "bytesWritten")?.clone()
    };
    let acknowledged_written = num(&acknowledged);
    if acknowledged_written.is_some_and(|w| w > byte_length) {
        return Err(err("Native image receipt exceeds the declared length"));
    }
    if acknowledged_written != Some(byte_length) {
        return chunk_result(get(&opened, "artifactId")?, &acknowledged, false, None);
    }
    let artifact = op(ctx, "files.commitArtifact", json!({ "writeSessionId": get(&opened, "writeSessionId")? }))?;
    if get(&artifact, "artifactId")? != get(&opened, "artifactId")?
        || num(get(&artifact, "byteLength")?) != Some(byte_length)
        || get(&artifact, "contentDigest")? != &p["contentDigest"]
    {
        return Err(err("Native image artifact does not match the frozen rendered snapshot"));
    }
    chunk_result(get(&artifact, "artifactId")?, get(&artifact, "byteLength")?, true, Some(&artifact))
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

/// `files.stageBytes` of `host-ctx.ts`: begin, append in 768 KiB chunks, commit.
/// (Core refuses an append chunk over 1 MiB, so the chunk stays at 768 KiB.)
pub fn stage_bytes(ctx: &Ctx, operation_id: &str, file_name: &str, bytes: &[u8]) -> R {
    let content_digest = sha256_hex(bytes);
    let opened = op(
        ctx,
        "files.beginArtifact",
        json!({ "operationId": operation_id, "fileName": file_name, "byteLength": bytes.len(), "contentDigest": content_digest }),
    )?;
    let written = num(get(&opened, "bytesWritten")?);
    let Some(mut offset) = written.filter(|w| is_safe_integer(*w) && *w >= 0.0 && *w <= bytes.len() as f64).map(|w| w as usize) else {
        return Err(err("Native artifact staging returned an invalid offset"));
    };
    let chunk_size = 768 * 1024;
    while offset < bytes.len() {
        let end = (offset + chunk_size).min(bytes.len());
        let ack = op(
            ctx,
            "files.appendArtifact",
            json!({ "writeSessionId": get(&opened, "writeSessionId")?, "offset": offset, "dataBase64": base64_encode(&bytes[offset..end]) }),
        )?;
        match num(get(&ack, "bytesWritten")?) {
            Some(w) if is_safe_integer(w) && w == end as f64 => offset = end,
            _ => return Err(err("Native artifact staging acknowledged an unexpected offset")),
        }
    }
    op(ctx, "files.commitArtifact", json!({ "writeSessionId": get(&opened, "writeSessionId")? }))
}

fn publication_key(resource_id: &str, attachment_id: &Value, file_path: &str) -> String {
    format!("{resource_id}:{}:{}", to_js_string(attachment_id), sha256_hex(file_path.as_bytes()))
}

/// `artifact.operationId.length === 0`
fn operation_id_is_empty(artifact: &Value) -> Result<bool, MethodError> {
    match artifact.get("operationId") {
        None => Err(err("Cannot read properties of undefined (reading 'length')")),
        Some(Value::Null) => Err(MethodError::new(null_read_message("length"))),
        Some(Value::String(s)) => Ok(utf16_len(s) == 0),
        Some(Value::Array(a)) => Ok(a.is_empty()),
        Some(_) => Ok(false),
    }
}

pub fn replace_media(ctx: &Ctx, params: Value) -> R {
    const FIELDS: &[Field] = &[
        string("resourceId"),
        schema::number("attachmentId"),
        string("filePath"),
        opt_string("artifactId"),
        opt_string("dataBase64"),
        opt_string("operationId"),
        opt_string("contentDigest"),
    ];
    let p = schema::parse(&params, FIELDS)?;
    let resource_id = p["resourceId"].as_str().unwrap_or_default().to_owned();
    let file_path = p["filePath"].as_str().unwrap_or_default().to_owned();
    let param_str = |key: &str| p.get(key).and_then(Value::as_str);
    let (p_artifact, p_data, p_operation, p_digest) =
        (param_str("artifactId"), param_str("dataBase64"), param_str("operationId"), param_str("contentDigest"));

    select_word_press_resource(ctx, &resource_id)?;
    let attachment_id = &p["attachmentId"];
    if !num(attachment_id).is_some_and(|f| is_safe_integer(f) && f >= 1.0) {
        return Err(err("A positive attachment id is required"));
    }
    let supplied_data_digest = match p_data {
        Some(data) => Some(sha256_hex(&decode_bounded_base64(data)?)),
        None => None,
    };
    let selector = file_path.clone();
    if selector.is_empty() || (p_artifact.is_some_and(|a| !a.is_empty()) && p_data.is_some_and(|d| !d.is_empty())) {
        return Err(err("Exactly one image publication byte source is required"));
    }
    let file_name = node_basename(&file_path);
    if file_name.is_empty()
        || file_name == "."
        || file_name == ".."
        || utf16_len(&file_name) > 255
        || file_name.chars().any(|c| c <= '\u{1f}' || c == '\u{7f}')
    {
        return Err(err("The edited image filename is invalid"));
    }

    let key = publication_key(&resource_id, attachment_id, &selector);
    let raw = op(ctx, "appcache.get", json!({ "namespace": IMAGE_PUBLISHING_NAMESPACE, "key": key }))?;
    let mut prior = Value::Null;
    if truthy(&raw) {
        prior = serde_json::from_str(&to_js_string(&raw)).map_err(|_| err("The saved image publication receipt is invalid"))?;
    }
    let has_pending = prop(&prior, "state").as_str() == Some("pending");
    let mut artifact_id: Value = if has_pending { prop(&prior, "artifactId").clone() } else { Value::Null };
    let mut digest: Value = if has_pending { prop(&prior, "digest").clone() } else { Value::Null };
    let mut operation_id: Value = if has_pending {
        prop(&prior, "operationId").clone()
    } else {
        p_operation.map_or(Value::Null, |s| Value::String(s.to_owned()))
    };
    let mut opened_artifact: Option<Value> = None;
    if has_pending && (!truthy(&artifact_id) || !truthy(&digest) || !truthy(&operation_id)) {
        return Err(err("The previous image publication receipt is incomplete and remains unavailable"));
    }
    let differs = |supplied: Option<&str>, stored: &Value| supplied.is_some_and(|s| !s.is_empty() && stored.as_str() != Some(s));
    if has_pending && differs(p_operation, &operation_id) {
        return Err(err("A previous image publication is unresolved; reuse its original operation"));
    }
    if has_pending && differs(p_artifact, &artifact_id) {
        return Err(err("A previous image publication is unresolved; reuse its original artifact"));
    }
    if has_pending && differs(p_digest, &digest) {
        return Err(err("A previous image publication has an unknown result; resolve it before publishing newer bytes"));
    }
    if has_pending && differs(supplied_data_digest.as_deref(), &digest) {
        return Err(err("A previous image publication has an unknown result; resolve it before publishing newer bytes"));
    }
    if !has_pending {
        let mut staged_id: Value = p_artifact.map_or(Value::Null, |s| Value::String(s.to_owned()));
        let default_digest_input = |digest: &Value| format!("{resource_id}:{}:{selector}:{}", to_js_string(attachment_id), to_js_string(digest));
        if let Some(data) = p_data {
            let bytes = decode_bounded_base64(data)?;
            digest = supplied_data_digest.clone().map_or(Value::Null, Value::String);
            if p_digest.is_some_and(|d| !d.is_empty()) && digest.as_str() != p_digest {
                return Err(err("Image content digest does not match caller-owned bytes"));
            }
            let stage_operation = format!("image-publish:{}", sha256_hex(default_digest_input(&digest).as_bytes()));
            staged_id = get(&stage_bytes(ctx, &stage_operation, &file_name, &bytes)?, "artifactId")?.clone();
        } else if !truthy(&staged_id) && !file_path.is_empty() {
            let selected = op(ctx, "localFs.resolveInput", json!({ "path": file_path }))?;
            let stage_operation = format!("image-source:{}", sha256_hex(format!("{resource_id}:{}:{selector}", to_js_string(attachment_id)).as_bytes()));
            let staged = op(
                ctx,
                "files.stageUpload",
                json!({ "leaseId": get(&selected, "leaseId")?, "operationId": stage_operation, "fileName": file_name }),
            )?;
            staged_id = get(&staged, "artifactId")?.clone();
        }
        if !truthy(&staged_id) {
            return Err(err("Image publication has no admitted byte source"));
        }
        let opened = op(ctx, "files.openArtifact", json!({ "artifactId": staged_id }))?;
        if !truthy(get(&opened, "leaseId")?) {
            return Err(err("The staged image has no read lease"));
        }
        if num(get(&opened, "byteLength")?) == Some(0.0) {
            return Err(err("The edited image file is empty"));
        }
        artifact_id = get(&opened, "artifactId")?.clone();
        digest = get(&opened, "contentDigest")?.clone();
        if p_digest.is_some_and(|d| !d.is_empty()) && digest.as_str() != p_digest {
            return Err(err("Image artifact digest does not match the frozen snapshot"));
        }
        operation_id = match p_operation {
            Some(given) => Value::String(given.to_owned()),
            None => Value::String(format!("image-publish:{}", sha256_hex(default_digest_input(&digest).as_bytes()))),
        };
        opened_artifact = Some(opened);
    }
    if !truthy(&artifact_id) || !truthy(&digest) || !truthy(&operation_id) {
        return Err(err("Image publication identity is unavailable"));
    }
    let artifact = match opened_artifact {
        Some(opened) => opened,
        None => op(ctx, "files.openArtifact", json!({ "artifactId": artifact_id }))?,
    };
    if !truthy(get(&artifact, "leaseId")?)
        || num(get(&artifact, "byteLength")?) == Some(0.0)
        || get(&artifact, "contentDigest")? != &digest
        || operation_id_is_empty(&artifact)?
    {
        return Err(err("The frozen image artifact is no longer readable"));
    }
    let receipt = |state: &str| {
        json!({ "operationId": operation_id, "digest": digest, "artifactId": artifact_id, "fileName": file_name, "selector": selector, "state": state })
    };
    op(
        ctx,
        "appcache.set",
        json!({ "namespace": IMAGE_PUBLISHING_NAMESPACE, "key": key, "value": receipt("pending").to_string() }),
    )?;
    let result = op(
        ctx,
        "methods.invoke",
        json!({
            "name": "@rightplace/wp-core.replaceMediaFile",
            "params": {
                "resourceId": resource_id,
                "attachmentId": attachment_id,
                "leaseId": get(&artifact, "leaseId")?,
                "fileName": file_name,
                "operationId": operation_id,
            }
        }),
    )?;
    op(
        ctx,
        "appcache.set",
        json!({ "namespace": IMAGE_PUBLISHING_NAMESPACE, "key": key, "value": receipt("completed").to_string() }),
    )?;
    Ok(result)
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
    op(ctx, "methods.invoke", json!({ "name": "@rightplace/wp-core.wpContentSync", "params": call }))
}

#[cfg(test)]
pub fn stage_bytes_for_test(ctx: &Ctx, operation_id: &str, file_name: &str, bytes: &[u8]) -> R {
    stage_bytes(ctx, operation_id, file_name, bytes)
}
