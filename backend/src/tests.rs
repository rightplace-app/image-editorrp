//! TS-vs-Rust parity. `parity.json` was recorded by running the TypeScript
//! handlers (`../src/methods/*.ts`) against the real `host-ctx.ts` (shared
//! sidecar realm for the 43 shared methods, isolated realm for
//! `stageRenderedImageChunk`, `replaceMedia` and `syncContent`) over a
//! recording transport that replays scripted replies, one per operation in
//! order. Each case is replayed here: the exact host operations
//! (`core.invoke` for the shared realm) must match, and so must the result or
//! the error message. A string of more than 5 000 characters is stored as
//! `{"$rep": unit, "n": count, "tail": rest}`.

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
    assert_eq!(declared.len(), 46);
    assert_eq!(declared, exported);
}

#[test]
fn replays_every_recorded_typescript_case() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("../parity.json")).unwrap();
    assert!(cases.len() >= 700, "{} cases", cases.len());
    let mut used_commands: BTreeSet<String> = BTreeSet::new();
    let mut verbs: BTreeSet<String> = BTreeSet::new();
    for case in cases {
        let case = expand(&case);
        let name = case["name"].as_str().unwrap().to_owned();
        let verb = case["verb"].as_str().unwrap().to_owned();
        verbs.insert(verb.clone());
        if verb == "saveImage" {
            // `saveImage` no longer sends bytes through `core.invoke`; the
            // `save_image_*` tests below cover it. The command stays declared
            // because `files.writeArtifactToPath` checks it.
            used_commands.insert("cmd_fs_write_binary".to_owned());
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
        for call in calls.as_array().unwrap() {
            if call["op"] == "core.invoke" {
                used_commands.insert(call["params"]["cmd"].as_str().unwrap().to_owned());
            }
        }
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
    // Every method but `commitChanges` (undeclared) was recorded.
    let declared: BTreeSet<String> =
        RP_METHOD_VERBS.iter().map(|v| (*v).to_owned()).collect();
    assert_eq!(verbs, declared);
    // The declared command list is exactly the set the shared-realm methods called.
    let manifest = manifest();
    let declared_commands: BTreeSet<String> =
        manifest["portable"]["commands"].as_array().unwrap().iter().map(|c| c.as_str().unwrap().to_owned()).collect();
    assert_eq!(declared_commands, used_commands);
}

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
    assert_eq!(path_join(&[json!("/p"), json!("rightplace"), json!(".originals"), json!("R1")]).unwrap(), "/p/rightplace/.originals/R1");
    assert_eq!(path_join(&[json!("C:\\p\\"), json!("x")]).unwrap(), "C:\\p\\x");
    assert_eq!(path_join(&[json!(""), json!("x")]).unwrap(), "x");
    assert_eq!(path_basename("/a/b/", "fb"), "b");
    assert_eq!(path_basename("/", "fb"), "fb");
    assert_eq!(path_basename("a\\b.png", "fb"), "b.png");
    assert_eq!(node_basename("/img/a.png"), "a.png");
    assert_eq!(node_basename("/img/"), "img");
}

/// A host that behaves like Core for artifact staging and the path write.
fn artifact_world() -> Rc<RefCell<Vec<(String, Value)>>> {
    let seen: Rc<RefCell<Vec<(String, Value)>>> = Rc::default();
    let seen_in = seen.clone();
    let total = Rc::new(RefCell::new(0u64));
    set_op_handler(move |op, params| {
        seen_in.borrow_mut().push((op.to_owned(), params.clone()));
        Ok(match op {
            "files.beginArtifact" => json!({ "artifactId": "A1", "writeSessionId": "W1", "bytesWritten": 0 }),
            "files.appendArtifact" => {
                let len = support::decode_bounded_base64(params["dataBase64"].as_str().unwrap()).unwrap().len() as u64;
                assert_eq!(params["offset"].as_u64().unwrap(), *total.borrow());
                assert!(len <= 1024 * 1024, "Core refuses a chunk over 1 MiB");
                *total.borrow_mut() += len;
                json!({ "bytesWritten": *total.borrow() })
            }
            "files.commitArtifact" => json!({ "artifactId": "A1", "byteLength": *total.borrow() }),
            "files.writeArtifactToPath" => json!({ "byteLength": *total.borrow() }),
            _ => Value::Null,
        })
    });
    seen
}

#[test]
fn save_image_stages_the_bytes_then_writes_the_artifact() {
    let seen = artifact_world();
    let out = save_image_value(&ctx(), json!({ "path": "/img/a.png", "basePath": "/img", "data": [1, 2, 255], "extra": 1 })).unwrap();
    assert_eq!(out, Value::Null);
    let calls = seen.borrow();
    let ops: Vec<&str> = calls.iter().map(|(o, _)| o.as_str()).collect();
    assert_eq!(ops, ["files.beginArtifact", "files.appendArtifact", "files.commitArtifact", "files.writeArtifactToPath"]);
    let begin = &calls[0].1;
    assert_eq!(begin["fileName"], "a.png");
    assert_eq!(begin["byteLength"], 3);
    assert_eq!(begin["contentDigest"], support::sha256_hex(&[1, 2, 255]));
    assert!(begin["operationId"].as_str().unwrap().starts_with("image-save:"));
    assert_eq!(calls[1].1, json!({ "writeSessionId": "W1", "offset": 0, "dataBase64": "AQL/" }));
    assert_eq!(calls[2].1, json!({ "writeSessionId": "W1" }));
    assert_eq!(calls[3].1, json!({ "artifactId": "A1", "path": "/img/a.png", "basePath": "/img" }));
}

#[test]
fn save_image_of_nothing_commits_an_empty_artifact() {
    let seen = artifact_world();
    save_image_value(&ctx(), json!({ "path": "/a.png", "basePath": "/", "data": [] })).unwrap();
    let ops: Vec<String> = seen.borrow().iter().map(|(o, _)| o.clone()).collect();
    assert_eq!(ops, ["files.beginArtifact", "files.commitArtifact", "files.writeArtifactToPath"]);
}

#[test]
fn save_image_chunks_an_image_larger_than_the_request_limit() {
    // 13 MiB of bytes as a JSON number array: far over the 12 MiB op limit
    // `core.invoke` would have hit, now sent in chunks.
    let size: usize = 13 * 1024 * 1024;
    let data: Vec<u8> = (0..size).map(|i| (i % 251) as u8).collect();
    let seen = artifact_world();
    let array: Vec<Value> = data.iter().map(|b| json!(b)).collect();
    save_image_value(&ctx(), json!({ "path": "/big/shot.png", "basePath": "/big", "data": array })).unwrap();
    let calls = seen.borrow();
    assert_eq!(calls[0].1["byteLength"], size);
    assert_eq!(calls[0].1["contentDigest"], support::sha256_hex(&data));
    let appends: Vec<&(String, Value)> = calls.iter().filter(|(o, _)| o == "files.appendArtifact").collect();
    assert_eq!(appends.len(), size.div_ceil(768 * 1024));
    let mut rebuilt = Vec::new();
    for (_, params) in &appends {
        rebuilt.extend(support::decode_bounded_base64(params["dataBase64"].as_str().unwrap()).unwrap());
    }
    assert_eq!(rebuilt, data);
    assert_eq!(calls.last().unwrap().0, "files.writeArtifactToPath");
    // No byte array went through a single op.
    assert!(calls.iter().all(|(o, _)| o != "core.invoke"));
}

#[test]
fn save_image_refuses_bad_params_and_bad_bytes() {
    let seen = artifact_world();
    let bad = save_image_value(&ctx(), json!({ "path": "/a.png", "basePath": "/", "data": [1, "2"] })).unwrap_err();
    assert_eq!((bad.message.as_str(), bad.code.as_deref()), ("Validation failed for params", Some("METHOD_VALIDATION_FAILED")));
    assert_eq!(save_image_value(&ctx(), json!({ "path": "/a.png", "basePath": "/" })).unwrap_err().message, "Validation failed for params");
    assert!(save_image_value(&ctx(), json!({ "path": "/a.png", "basePath": "/", "data": [1, 2.5] })).is_err());
    assert!(save_image_value(&ctx(), json!({ "path": "/a.png", "basePath": "/", "data": [256] })).is_err());
    assert!(seen.borrow().is_empty());
}

#[test]
fn save_image_surfaces_the_host_write_error() {
    set_op_handler(|op, _| match op {
        "files.beginArtifact" => Ok(json!({ "artifactId": "A1", "writeSessionId": "W1", "bytesWritten": 0 })),
        "files.appendArtifact" => Ok(json!({ "bytesWritten": 1 })),
        "files.commitArtifact" => Ok(json!({ "artifactId": "A1" })),
        _ => Err(("failed".into(), "Cannot write".into())),
    });
    assert_eq!(save_image_value(&ctx(), json!({ "path": "/a.png", "basePath": "/", "data": [1] })).unwrap_err().message, "Cannot write");
}
