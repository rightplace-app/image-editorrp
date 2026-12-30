//! An image of a Local Folder, opened from there ("Edit in Image Editor") and saved over its file.
//! The Local Folder Applet reads and writes it: it holds the person's grant for that folder, and
//! refuses a path outside it.

use crate::schema::{self, string, Field};
use crate::support::{prop, R};
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Map, Value};

/// The largest file a folder reads or writes in one call.
const MAX_BASE64: usize = 8 * 1024 * 1024 / 3 * 4 + 4;

/// The call's own `resourceId` is the Resource the call runs on, so the folder comes as `hostUuid`.
fn target(ctx: &Ctx, p: &mut Map<String, Value>) -> Result<Map<String, Value>, MethodError> {
    let folder = p.remove("hostUuid").unwrap_or(Value::Null);
    let rows = ctx.op("resources.listByType", json!({ "resourceType": "folder" }))?;
    let known = rows.as_array().is_some_and(|list| list.iter().any(|row| row.is_object() && folder.is_string() && *prop(row, "id") == folder));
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
    let call = target(ctx, &mut p)?;
    Ok(ctx.op("methods.invoke", json!({ "name": "@rightplace/local-folder.readFileBase64", "params": call }))?)
}

pub fn write_folder_image(ctx: &Ctx, params: Value) -> R {
    const FIELDS: &[Field] = &[string("hostUuid"), string("folder"), string("path"), string("dataBase64")];
    let mut p = schema::parse(&params, FIELDS)?;
    drop(params);
    let data = p.remove("dataBase64").unwrap_or(Value::Null);
    match data.as_str().map_or(0, str::len) {
        0 => return Err(MethodError::new("The edited image is empty")),
        n if n > MAX_BASE64 => return Err(MethodError::new("The edited image is over 8 MB. Make it smaller first.")),
        _ => {}
    }
    let mut call = target(ctx, &mut p)?;
    call.insert("dataBase64".into(), data);
    ctx.op("methods.invoke", json!({ "name": "@rightplace/local-folder.writeFileBase64", "params": call }))?;
    Ok(Value::Null)
}
