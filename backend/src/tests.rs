//! TS-vs-Rust parity. `parity.json` was recorded by running the TypeScript
//! handlers (`../src/methods/*.ts`) against the real `host-ctx.ts` (shared
//! sidecar realm for the 43 shared methods, isolated realm for
//! `stageRenderedImageChunk`, `replaceMedia` and `syncContent`) over a
//! recording transport that replays scripted replies, one per operation in
//! order. Each case is replayed here: the exact host operations
//! (`core.invoke` for the shared realm) must match, and so must the result or
//! the error message. A string of more than 5 000 characters is stored as
//! `{"$rep": unit, "n": count, "tail": rest}`.
//!
//! Since 0.3 the methods that read or wrote image files work in the
//! Resource's folder and run the engine in this module instead of calling
//! Core's commands; their recorded cases no longer describe them and are
//! skipped (`MOVED`). `root_world` below covers them.

use super::*;
use rp_applet_guest::testing::set_op_handler;
use std::cell::RefCell;
use std::collections::BTreeSet;
use std::rc::Rc;

fn ctx() -> Ctx {
    Ctx { applet_id: APPLET_ID.to_owned(), resource_id: Some("R1".to_owned()) }
}

/// `saveImage` with `Value` params, as its `RP_METHODS` entry.
fn save_image_value(ctx: &Ctx, params: Value) -> R {
    rp_applet_guest::call_bytes(ctx, params, "data", save_image)
}

fn expand(v: &Value) -> Value {
    match v {
        Value::Object(o) if o.contains_key("$rep") => {
            let unit = o["$rep"].as_str().unwrap();
            let n = o["n"].as_u64().unwrap() as usize;
            Value::String(format!("{}{}", unit.repeat(n), o["tail"].as_str().unwrap()))
        }
        Value::Object(o) => Value::Object(o.iter().map(|(k, x)| (k.clone(), expand(x))).collect()),
        Value::Array(a) => Value::Array(a.iter().map(expand).collect()),
        other => other.clone(),
    }
}

fn manifest() -> Value {
    serde_json::from_str(include_str!("../../applet.json")).unwrap()
}

#[test]
fn every_declared_method_is_exported() {
    let prefix = format!("{APPLET_ID}.");
    let mut declared: Vec<String> =
        manifest()["methods"].as_array().unwrap().iter().map(|m| m["name"].as_str().unwrap().trim_start_matches(&prefix).to_owned()).collect();
    let mut exported: Vec<String> = RP_METHOD_VERBS.iter().map(|v| (*v).to_owned()).collect();
    declared.sort();
    exported.sort();
    assert_eq!(declared.len(), 50);
    assert_eq!(declared, exported);
}

#[test]
fn replays_every_recorded_typescript_case() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("../parity.json")).unwrap();
    assert!(cases.len() >= 700, "{} cases", cases.len());
    let mut verbs: BTreeSet<String> = BTreeSet::new();
    for case in cases {
        let case = expand(&case);
        let name = case["name"].as_str().unwrap().to_owned();
        let verb = case["verb"].as_str().unwrap().to_owned();
        verbs.insert(verb.clone());
        if MOVED.contains(&verb.as_str()) || verb.starts_with("adjust") || verb.starts_with("draw") {
            continue;
        }
        let replies: Vec<Value> = case["replies"].as_array().unwrap().clone();
        let seen: Rc<RefCell<Vec<Value>>> = Rc::default();
        let queue = Rc::new(RefCell::new(replies.into_iter()));
        let (seen_in, queue_in) = (seen.clone(), queue.clone());
        set_op_handler(move |op, params| {
            seen_in.borrow_mut().push(json!({ "op": op, "params": params }));
            match queue_in.borrow_mut().next() {
                Some(reply) if reply.get("err").is_some() => Err(("failed".into(), reply["err"].as_str().unwrap().into())),
                Some(reply) => Ok(reply.get("ok").cloned().unwrap_or(Value::Null)),
                None => Ok(Value::Null),
            }
        });
        let handler = RP_METHODS.iter().find(|(v, _)| *v == verb).unwrap().1;
        let outcome = handler(&ctx(), case["params"].clone());
        let calls = Value::Array(seen.borrow().clone());
        assert_eq!(calls, case["calls"], "{name}: host operations");
        assert!(calls.as_array().unwrap().iter().all(|c| c["op"] != "core.invoke"), "{name}: core.invoke");
        match (&case["error"], outcome) {
            (Value::Null, Ok(mut result)) => {
                if verb == "health" {
                    // pid, nodeVersion and serverTs vary per host; the shape is fixed.
                    assert_eq!(result["appletId"], case["result"]["appletId"], "{name}: appletId");
                    assert!(result["pid"].is_i64() && result["nodeVersion"].is_string() && result["serverTs"].is_i64(), "{name}: shape");
                    result = json!(null);
                    assert!(result.is_null());
                } else {
                    assert_eq!(result, case["result"], "{name}: result");
                }
            }
            (Value::String(message), Err(err)) => {
                assert_eq!(&err.message, message, "{name}: error");
                if message.starts_with("Validation failed for") {
                    assert_eq!(err.code.as_deref(), Some("METHOD_VALIDATION_FAILED"), "{name}: code");
                }
            }
            (expected, got) => panic!("{name}: expected {expected:?}, got {got:?}"),
        }
    }
    // The kept cases still cover the unchanged methods.
    for verb in ["health", "replaceMedia", "stageRenderedImageChunk", "syncContent"] {
        assert!(verbs.contains(verb), "{verb}");
    }
    assert!(manifest()["portable"].get("commands").is_none(), "no command of the app is declared");
}

/// Verbs whose recorded cases describe the former `core.invoke` path.
const MOVED: &[&str] = &[
    "openImage", "saveImage", "announceContentChanged", "getResourceContext", "restoreOriginal", "rotate", "flipHorizontal",
    "flipVertical", "crop", "resize", "skew", "sharpen", "blur", "noiseReduction", "grayscale", "sepia", "invert", "grain",
    "vignette", "fade", "pixelateRegion", "blurRegion",
];

#[test]
fn health_matches_the_documented_shape() {
    let out = health(&ctx(), json!({})).unwrap();
    assert_eq!(out["ok"], true);
    assert_eq!(out["appletId"], APPLET_ID);
    assert_eq!(out["pid"], 0);
    assert_eq!(out["nodeVersion"], "unknown");
    assert!(out["serverTs"].is_i64());
    let anon = health(&Ctx::default(), json!({})).unwrap();
    assert_eq!(anon["appletId"], APPLET_ID);
}

#[test]
fn staging_walks_a_large_image_in_768_kib_chunks() {
    // 1 600 000 bytes: begin at 0, three appends (786 432 + 786 432 + 27 136), commit.
    let data = vec![7u8; 1_600_000];
    let seen: Rc<RefCell<Vec<(String, Value)>>> = Rc::default();
    let seen_in = seen.clone();
    set_op_handler(move |op, params| {
        seen_in.borrow_mut().push((op.to_owned(), params.clone()));
        Ok(match op {
            "files.beginArtifact" => json!({ "artifactId": "A1", "writeSessionId": "W1", "bytesWritten": 0 }),
            "files.appendArtifact" => json!({ "bytesWritten": params["offset"].as_u64().unwrap() + support::decode_bounded_base64(params["dataBase64"].as_str().unwrap()).unwrap().len() as u64 }),
            _ => json!({ "artifactId": "A1" }),
        })
    });
    publish::stage_bytes_for_test(&ctx(), "op", "a.png", &data).unwrap();
    let calls = seen.borrow();
    let ops: Vec<&str> = calls.iter().map(|(o, _)| o.as_str()).collect();
    assert_eq!(ops, ["files.beginArtifact", "files.appendArtifact", "files.appendArtifact", "files.appendArtifact", "files.commitArtifact"]);
    let offsets: Vec<u64> = calls.iter().filter(|(o, _)| o == "files.appendArtifact").map(|(_, p)| p["offset"].as_u64().unwrap()).collect();
    assert_eq!(offsets, [0, 786_432, 1_572_864]);
    assert_eq!(calls[0].1["contentDigest"], support::sha256_hex(&data));
    assert_eq!(calls[0].1["byteLength"], 1_600_000);
}

#[test]
fn helpers_agree_with_node() {
    use support::*;
    assert_eq!(base64_encode(b"hello"), "aGVsbG8=");
    assert_eq!(decode_bounded_base64("aGVsbG8=").unwrap(), b"hello");
    assert_eq!(decode_bounded_base64("").unwrap(), b"");
    assert!(decode_bounded_base64("aGVsbG8").is_err());
    assert_eq!(decode_bounded_base64("aGVsbG9=").unwrap_err().message, "Image publication bytes are not canonical base64");
    assert_eq!(decode_bounded_base64("a$Vs").unwrap_err().message, "Image publication bytes are not valid bounded base64");
    assert_eq!(sha256_hex(b"hello"), "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
    assert_eq!(node_basename("/img/a.png"), "a.png");
    assert_eq!(node_basename("/img/"), "img");
}

// ── 0.3: the Resource's folder and the engine in this module ─────────────

use std::collections::BTreeMap;

/// A host that behaves like Core for the folder (`image-files`), file leases
/// and streams, the Resource's config, drops and the picker.
#[derive(Default)]
struct World {
    files: BTreeMap<String, Vec<u8>>,
    /// Folders inside the root (the root itself always exists).
    dirs: std::collections::BTreeSet<String>,
    outside: BTreeMap<String, Vec<u8>>,
    config: serde_json::Map<String, Value>,
    revision: u64,
    leases: BTreeMap<String, (String, bool, bool)>,
    reads: BTreeMap<String, (Vec<u8>, usize)>,
    writes: BTreeMap<String, (String, bool, Vec<u8>)>,
    ops: Vec<String>,
    notified: usize,
}

fn root_world(world: World) -> Rc<RefCell<World>> {
    let world = Rc::new(RefCell::new(world));
    let w = world.clone();
    set_op_handler(move |op, params| {
        let mut w = w.borrow_mut();
        w.ops.push(op.to_owned());
        let path = params["path"].as_str().unwrap_or_default().to_owned();
        let next = |w: &World| format!("L{}", w.leases.len() + w.reads.len() + w.writes.len());
        Ok(match op {
            "localFs.openResourceRoot" => {
                assert_eq!(params["profileId"], "image-files");
                json!({ "rootGrantId": "G" })
            }
            "localFs.resourceRoot.exists" => json!(w.files.contains_key(&path) || w.dirs.contains(&path)),
            "localFs.resourceRoot.mkdir" => {
                w.dirs.insert(path);
                Value::Null
            }
            "localFs.resourceRoot.stat" => match w.files.get(&path) {
                Some(bytes) => json!({ "size": bytes.len(), "isDir": false }),
                None => return Err(("not_found".into(), "missing".into())),
            },
            "localFs.resourceRoot.leaseFile" => {
                let id = next(&w);
                let write = params["access"] == "write";
                // Core canonicalizes a write target's parent: a missing folder
                // refuses the lease.
                if let Some((parent, _)) = path.rsplit_once('/') {
                    if write && !w.dirs.contains(parent) {
                        return Err(("stale_context".into(), "root file lease could not be issued".into()));
                    }
                }
                w.leases.insert(id.clone(), (path, write, false));
                json!({ "leaseId": id })
            }
            "localFs.openRead" => {
                let lease = params["leaseId"].as_str().unwrap().to_owned();
                let (path, _, outside) = w.leases.get(&lease).cloned().expect("a lease");
                let bytes = if outside { w.outside[&path].clone() } else { w.files.get(&path).cloned().ok_or(("stale_context".to_owned(), "root file is unavailable".to_owned()))? };
                let id = next(&w);
                w.reads.insert(id.clone(), (bytes, 0));
                json!({ "sessionId": id })
            }
            "localFs.readChunk" => {
                let (bytes, at) = w.reads.get_mut(params["sessionId"].as_str().unwrap()).unwrap();
                let want = params["bytes"].as_u64().unwrap() as usize;
                assert!(want <= 256 * 1024);
                let end = (*at + want).min(bytes.len());
                let piece = bytes[*at..end].to_vec();
                *at = end;
                json!({ "data": support::base64_encode(&piece), "eof": end == bytes.len() })
            }
            "localFs.closeRead" => Value::Null,
            "localFs.beginWrite" => {
                let lease = params["leaseId"].as_str().unwrap().to_owned();
                let (path, write, _) = w.leases[&lease].clone();
                assert!(write, "a read lease cannot write");
                let overwrite = params["overwrite"] != false;
                if !overwrite && w.files.contains_key(&path) {
                    return Err(("conflict".into(), "exists".into()));
                }
                let id = next(&w);
                w.writes.insert(id.clone(), (path, overwrite, Vec::new()));
                json!({ "sessionId": id })
            }
            "localFs.appendBytes" => {
                let bytes: Vec<u8> = params["bytes"].as_array().unwrap().iter().map(|b| b.as_u64().unwrap() as u8).collect();
                assert!(bytes.len() <= 1024 * 1024);
                w.writes.get_mut(params["sessionId"].as_str().unwrap()).unwrap().2.extend(bytes);
                Value::Null
            }
            "localFs.commitWrite" => {
                let (path, _, bytes) = w.writes.remove(params["sessionId"].as_str().unwrap()).unwrap();
                w.files.insert(path, bytes);
                Value::Null
            }
            "localFs.abortWrite" => Value::Null,
            "resource.getConfig" => Value::Object(w.config.clone()),
            "resource.getConfigWithRevision" => json!({ "config": w.config, "revision": w.revision }),
            "resource.compareAndSetConfig" => {
                assert_eq!(params["expected"], json!(w.revision));
                for (k, v) in params["partial"].as_object().unwrap() {
                    w.config.insert(k.clone(), v.clone());
                }
                w.revision += 1;
                json!({ "config": w.config, "revision": w.revision })
            }
            "session.bindCurrent" => json!({ "bindingRef": "B" }),
            "resource.notifyContentChanged" => {
                // Core refuses the notice without this invocation's binding.
                assert_eq!(params["bindingRef"], "B");
                assert!(params["resourceId"].as_str().is_some_and(|id| !id.is_empty()));
                w.notified += 1;
                Value::Null
            }
            "resources.get" => json!({ "id": "R1", "name": "Hero", "resourceType": "image_editor" }),
            "localFs.claimDrop" | "localFs.pickFile" => {
                let (name, bytes) = w.outside.iter().next().map(|(k, v)| (k.clone(), v.clone())).unwrap();
                let id = next(&w);
                w.leases.insert(id.clone(), (name.clone(), false, true));
                let _ = bytes;
                let file = json!({ "leaseId": id, "path": format!("/Users/x/Desktop/{name}"), "name": name });
                if op == "localFs.pickFile" { file } else { json!({ "files": [json!({ "leaseId": id, "path": "/Users/x/notes.txt", "name": "notes.txt" }), file] }) }
            }
            "core.invoke" => panic!("no command of the app may be called"),
            other => panic!("unexpected op {other}"),
        })
    });
    world
}

fn png(w: u32, h: u32) -> Vec<u8> {
    let img = image::RgbaImage::from_fn(w, h, |x, y| image::Rgba([(x * 40) as u8, (y * 40) as u8, 90, 255]));
    let mut out = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(img).write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

fn with_image(path: &str, bytes: Vec<u8>) -> World {
    let mut world = World::default();
    world.files.insert(path.to_owned(), bytes);
    world.config.insert("filePath".into(), json!(path));
    world.config.insert("folderPath".into(), json!("rightplace/image-editor/hero"));
    world
}

fn call(verb: &str, params: Value) -> R {
    RP_METHODS.iter().find(|(v, _)| *v == verb).unwrap().1(&ctx(), params)
}

#[test]
fn an_operation_backs_up_once_edits_in_place_and_notifies() {
    let original = png(6, 4);
    let world = root_world(with_image("hero.png", original.clone()));
    let out = call("rotate", json!({ "resourceId": "R1", "angle": 90 })).unwrap();
    assert_eq!(out, json!({ "ok": true, "width": 4, "height": 6, "format": "png", "outputPath": "hero.png" }));
    {
        let w = world.borrow();
        assert_eq!(w.files[".originals/hero.png"], original);
        assert_eq!(image::load_from_memory(&w.files["hero.png"]).unwrap().to_rgba8().dimensions(), (4, 6));
        assert_eq!(w.notified, 1);
    }
    // A second edit keeps the first backup.
    call("invert", json!({ "resourceId": "R1", "amount": 100 })).unwrap();
    assert_eq!(world.borrow().files[".originals/hero.png"], original);
    // Restore puts the first copy back and keeps the backup.
    assert_eq!(call("restoreOriginal", json!({ "resourceId": "R1" })).unwrap(), json!({ "ok": true, "restoredTo": "hero.png" }));
    let w = world.borrow();
    assert_eq!(w.files["hero.png"], original);
    assert!(w.files.contains_key(".originals/hero.png"));
    assert_eq!(w.notified, 3);
}

#[test]
fn the_engine_output_is_what_is_written() {
    let input = png(9, 7);
    let world = root_world(with_image("a/b.png", input.clone()));
    call("adjustBrightness", json!({ "resourceId": "R1", "amount": 30 })).unwrap();
    let op = crate::engine::parse::operation(&json!({ "type": "adjustBrightness", "amount": 30 })).unwrap();
    let expected = crate::engine::process(input.clone(), "a/b.png", "a/b.png", &op).unwrap();
    assert_eq!(world.borrow().files["a/b.png"], expected.bytes);
}

#[test]
fn an_image_outside_the_folder_is_refused_before_any_file_work() {
    let mut world = World::default();
    world.config.insert("filePath".into(), json!("/Users/x/Desktop/old.png"));
    let world = root_world(world);
    let err = call("blur", json!({ "resourceId": "R1", "amount": 10 })).unwrap_err();
    assert_eq!(err.message, process::OUTSIDE);
    let err = call("blur", json!({ "resourceId": "R1", "amount": 10, "filePath": "/etc/x.png" })).unwrap_err();
    assert_eq!(err.message, process::OUTSIDE);
    assert!(call("blur", json!({ "resourceId": "R1", "amount": 10, "filePath": "../x.png" })).is_err());
    assert_eq!(world.borrow().ops, ["resource.getConfig"]);
    let none = root_world(World::default());
    assert!(call("blur", json!({ "resourceId": "R1", "amount": 10 })).unwrap_err().message.contains("has no image yet"));
    drop(none);
}

#[test]
fn engine_errors_leave_the_image_alone() {
    let input = png(5, 5);
    let world = root_world(with_image("x.png", input.clone()));
    let err = call("crop", json!({ "resourceId": "R1", "x": 3, "y": 0, "width": 5, "height": 5 })).unwrap_err();
    assert_eq!(err.message, "Crop region (3,0,5,5) exceeds image bounds (5x5)");
    let w = world.borrow();
    assert_eq!(w.files["x.png"], input);
    assert_eq!(w.notified, 0);
}

#[test]
fn open_and_save_work_on_the_folder_and_stream_large_files() {
    let big: Vec<u8> = (0..1_300_000u32).map(|i| (i % 253) as u8).collect();
    let world = root_world(with_image("big.png", big.clone()));
    let out = call("openImage", json!({ "path": "big.png", "basePath": "ignored" })).unwrap();
    assert_eq!(out, Value::String(support::base64_encode(&big)));
    let data: Vec<Value> = (0..600_000u32).map(|i| json!(i % 256)).collect();
    assert_eq!(save_image_value(&ctx(), json!({ "path": "big.png", "data": data })).unwrap(), Value::Null);
    let w = world.borrow();
    assert_eq!(w.files["big.png"].len(), 600_000);
    assert_eq!(w.ops.iter().filter(|o| *o == "localFs.appendBytes").count(), 10);
    drop(w);
    assert_eq!(call("openImage", json!({ "path": "/abs/big.png" })).unwrap_err().message, process::OUTSIDE);
}

#[test]
fn imports_copy_into_the_folder_number_taken_names_and_set_the_config() {
    let world = root_world(with_image("photo.jpg", vec![1]));
    let import = |name: &str, data: Vec<Value>| {
        rp_applet_guest::call_bytes(&ctx(), json!({ "name": name, "data": data }), "data", import_image)
    };
    assert_eq!(import("photo.jpg", vec![json!(7), json!(8)]).unwrap(), json!({ "path": "photo (2).jpg", "name": "photo (2).jpg" }));
    assert_eq!(import("/Users/x/Desktop/photo.jpg", vec![json!(9)]).unwrap()["path"], "photo (3).jpg");
    assert_eq!(import("../..", vec![json!(1)]).unwrap()["path"], "image.png");
    let w = world.borrow();
    assert_eq!(w.files["photo (2).jpg"], [7, 8]);
    assert_eq!(w.files["photo.jpg"], [1]);
    assert_eq!(w.config["filePath"], "image.png");
    assert_eq!(w.config["sourceName"], "../..");
    assert_eq!(w.config["folderPath"], "rightplace/image-editor/hero", "other keys are kept");
}

#[test]
fn a_drop_and_a_pick_copy_the_image_through_its_lease() {
    let mut world = World::default();
    world.outside.insert("cat.webp".into(), vec![5, 6, 7]);
    let world = root_world(world);
    assert_eq!(call("importDrop", json!({ "receiptId": "D1" })).unwrap(), json!({ "path": "cat.webp", "name": "cat.webp" }));
    assert_eq!(call("pickImage", json!({})).unwrap()["path"], "cat (2).webp");
    let w = world.borrow();
    assert_eq!(w.files["cat.webp"], [5, 6, 7]);
    assert_eq!(w.config["filePath"], "cat (2).webp");
    assert_eq!(w.config["sourceName"], "cat.webp");
}

#[test]
fn context_reports_the_image_in_the_folder() {
    root_world(with_image("hero.png", vec![0; 42]));
    let out = call("getResourceContext", json!({ "resourceId": "R1" })).unwrap();
    assert_eq!(
        out["markdown"],
        "# Image Editor\n\n- **Resource:** `R1`\n- **Name:** Hero\n- **File:** `hero.png`\n- **Size:** 42 bytes\n"
    );
    assert_eq!(call("announceContentChanged", json!({ "resourceId": "R1" })).unwrap(), Value::Null);
}

#[test]
fn save_and_import_take_base64_text_too() {
    let world = root_world(with_image("a.png", vec![0]));
    save_image_value(&ctx(), json!({ "path": "a.png", "data": "AQL/" })).unwrap();
    assert_eq!(world.borrow().files["a.png"], [1, 2, 255]);
    let bad = save_image_value(&ctx(), json!({ "path": "a.png", "data": "**" })).unwrap_err();
    assert_eq!(bad.message, "data is not valid base64");
    let out = rp_applet_guest::call_bytes(&ctx(), json!({ "name": "b.png", "data": "BAU=" }), "data", import_image).unwrap();
    assert_eq!(out["path"], "b.png");
    assert_eq!(world.borrow().files["b.png"], [4, 5]);
}
