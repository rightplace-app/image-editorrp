//! The Resource's own folder (`nativeCapabilities.resourceFileRoots`, profile
//! `image-files`): every image the editor works on lives here, with its
//! `.originals/` backups (docs/proposals/2026-12-17-image-editor-wasm-processing.md, 8.2).
//! Paths are root-relative with `/` separators; Core resolves and confines them.

use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Value};

pub const PROFILE_ID: &str = "image-files";
/// Where `cmd_image_process` kept the first copy of an edited image.
pub const ORIGINALS: &str = ".originals";
/// `localFs.readChunk` returns at most 256 KiB (base64 text).
const CHUNK: usize = 256 * 1024;
/// `localFs.appendBytes` takes a JSON number per byte, a 48-byte `Value` each
/// on wasm32: 64 KiB pieces keep that near 3 MiB.
const WRITE_CHUNK: usize = 64 * 1024;

pub struct Root<'a> {
    ctx: &'a Ctx,
    grant: String,
}

/// A root-relative path: no absolute path, drive, `..`, empty or NUL
/// component. Backslashes are treated as separators.
pub fn checked(path: &str) -> Result<String, MethodError> {
    let unified = path.replace('\\', "/");
    let bad = || MethodError::invalid(format!("The image path must be inside the Image Editor folder: {path:?}"));
    if unified.is_empty() || unified.starts_with('/') || unified.as_bytes().get(1) == Some(&b':') || unified.contains('\0') {
        return Err(bad());
    }
    let parts: Vec<&str> = unified.split('/').filter(|p| !p.is_empty() && *p != ".").collect();
    if parts.is_empty() || parts.iter().any(|p| *p == "..") {
        return Err(bad());
    }
    Ok(parts.join("/"))
}

/// True for a path written by an older version: absolute, outside the folder.
pub fn is_outside(path: &str) -> bool {
    let unified = path.replace('\\', "/");
    unified.starts_with('/') || unified.as_bytes().get(1) == Some(&b':')
}

pub fn base_name(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

impl<'a> Root<'a> {
    pub fn open(ctx: &'a Ctx) -> Result<Self, MethodError> {
        let opened = ctx.op("localFs.openResourceRoot", json!({ "profileId": PROFILE_ID }))?;
        let grant = opened["rootGrantId"].as_str().ok_or_else(|| MethodError::new("The Image Editor folder is unavailable"))?.to_owned();
        Ok(Self { ctx, grant })
    }

    fn call(&self, operation: &str, path: &str, extra: Value) -> Result<Value, MethodError> {
        let mut params = json!({ "rootGrantId": self.grant, "path": path });
        if let Value::Object(fields) = extra {
            for (key, value) in fields {
                params[key] = value;
            }
        }
        Ok(self.ctx.op(&format!("localFs.resourceRoot.{operation}"), params)?)
    }

    pub fn exists(&self, path: &str) -> Result<bool, MethodError> {
        Ok(self.call("exists", path, json!({}))?.as_bool().unwrap_or(false))
    }

    pub fn stat(&self, path: &str) -> Result<Value, MethodError> {
        self.call("stat", path, json!({}))
    }

    /// Core issues a write lease only when the target's folder exists
    /// (`.originals` is made on the first edit of a Resource).
    fn ensure_parent(&self, path: &str) -> Result<(), MethodError> {
        if let Some((parent, _)) = path.rsplit_once('/') {
            if !parent.is_empty() && !self.exists(parent)? {
                self.call("mkdir", parent, json!({}))?;
            }
        }
        Ok(())
    }

    /// The whole file, streamed through a read lease.
    pub fn read(&self, path: &str) -> Result<Vec<u8>, MethodError> {
        let lease = self.call("leaseFile", path, json!({ "access": "read" }))?;
        read_lease(self.ctx, &lease["leaseId"])
    }

    /// Replace (or create) the file, streamed through a write lease; the
    /// target changes only at the commit.
    pub fn write(&self, path: &str, bytes: &[u8]) -> Result<(), MethodError> {
        self.ensure_parent(path)?;
        let lease = self.call("leaseFile", path, json!({ "access": "write" }))?;
        write_lease(self.ctx, &lease["leaseId"], bytes, true)
    }

    /// Create the file only if it does not exist (`overwrite: false`).
    pub fn create(&self, path: &str, bytes: &[u8]) -> Result<(), MethodError> {
        self.ensure_parent(path)?;
        let lease = self.call("leaseFile", path, json!({ "access": "write" }))?;
        write_lease(self.ctx, &lease["leaseId"], bytes, false)
    }
}

/// Read a whole file through a lease the invocation holds (a root file, a
/// drop or a picker).
pub fn read_lease(ctx: &Ctx, lease_id: &Value) -> Result<Vec<u8>, MethodError> {
    if !lease_id.is_string() {
        return Err(MethodError::new("The file could not be opened"));
    }
    let opened = ctx.op("localFs.openRead", json!({ "leaseId": lease_id }))?;
    let session = opened["sessionId"].as_str().ok_or_else(|| MethodError::new("The file could not be opened"))?.to_owned();
    let read = (|| {
        let mut out = Vec::new();
        loop {
            let chunk = ctx.op("localFs.readChunk", json!({ "sessionId": session, "bytes": CHUNK }))?;
            let piece = chunk["data"]
                .as_str()
                .and_then(|encoded| base64::Engine::decode(&base64::engine::general_purpose::STANDARD, encoded).ok())
                .ok_or_else(|| MethodError::new("The file read returned invalid bytes"))?;
            let eof = chunk["eof"] == true;
            if piece.is_empty() && !eof {
                return Err(MethodError::new("The file read stopped before the end"));
            }
            out.extend_from_slice(&piece);
            if eof {
                return Ok(out);
            }
        }
    })();
    let closed = ctx.op("localFs.closeRead", json!({ "sessionId": session }));
    let bytes = read?;
    closed?;
    Ok(bytes)
}

fn write_lease(ctx: &Ctx, lease_id: &Value, bytes: &[u8], overwrite: bool) -> Result<(), MethodError> {
    if !lease_id.is_string() {
        return Err(MethodError::new("The file could not be written"));
    }
    let opened = ctx.op("localFs.beginWrite", json!({ "leaseId": lease_id, "overwrite": overwrite }))?;
    let session = opened["sessionId"].as_str().ok_or_else(|| MethodError::new("File save could not start"))?.to_owned();
    let written = (|| -> Result<(), MethodError> {
        for piece in bytes.chunks(WRITE_CHUNK) {
            ctx.op("localFs.appendBytes", json!({ "sessionId": session, "bytes": piece }))?;
        }
        ctx.op("localFs.commitWrite", json!({ "sessionId": session }))?;
        Ok(())
    })();
    if written.is_err() {
        let _ = ctx.op("localFs.abortWrite", json!({ "sessionId": session }));
    }
    written
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn root_relative_paths_only() {
        assert_eq!(checked("a.png").unwrap(), "a.png");
        assert_eq!(checked("./x//b.jpg").unwrap(), "x/b.jpg");
        assert_eq!(checked("x\\b.jpg").unwrap(), "x/b.jpg");
        for bad in ["", "/a.png", "C:\\a.png", "../a.png", "x/../../a.png", "a\0.png", "."] {
            assert!(checked(bad).is_err(), "{bad:?}");
        }
        assert!(is_outside("/Users/a/b.png") && is_outside("C:\\b.png") && !is_outside("b.png"));
    }
}
