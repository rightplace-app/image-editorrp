//! The engine against Core's: `tests-data/engine/golden.json` was produced by
//! Core's `image_process/ops.rs` verbatim, driven as `cmd_image_process`
//! drove it (`image::open`, `ops::apply`, `save_and_result`), with `image`
//! 0.25.9, `imageproc` 0.25.1 and `fontdue` 0.9.3. Every case must give the
//! same file bytes (SHA-256), dimensions and format, or the same error text.

use super::{parse, process};
use serde_json::Value;
use sha2::{Digest, Sha256};

const DATA: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests-data/engine");

fn run(input: &str, op: &Value) -> Result<Value, String> {
    let bytes = std::fs::read(format!("{DATA}/{input}")).unwrap();
    let operation = parse::operation(op)?;
    let ext = input.rsplit('.').next().unwrap();
    let out = process(bytes, input, &format!("o.{ext}"), &operation)?;
    let sha: String = Sha256::digest(&out.bytes).iter().map(|b| format!("{b:02x}")).collect();
    Ok(serde_json::json!({ "width": out.width, "height": out.height, "format": out.format, "sha256": sha }))
}

#[test]
fn matches_core_engine_for_every_case() {
    let cases: Vec<Value> = serde_json::from_str(&std::fs::read_to_string(format!("{DATA}/golden.json")).unwrap()).unwrap();
    assert!(cases.len() >= 100);
    let mut failures = Vec::new();
    for case in &cases {
        let input = case["input"].as_str().unwrap();
        let got = run(input, &case["op"]);
        let expected = match (case.get("ok"), case.get("err")) {
            (Some(ok), _) => Ok(ok.clone()),
            (_, Some(err)) => Err(err.as_str().unwrap().replace(&format!("'{input}'"), "'INPUT'")),
            _ => unreachable!(),
        };
        let got = got.map_err(|e| e.replace(&format!("'{input}'"), "'INPUT'"));
        if got != expected {
            failures.push(format!("{} / {input}: got {got:?}, expected {expected:?}", case["name"]));
        }
    }
    assert!(failures.is_empty(), "{} mismatches:\n{}", failures.len(), failures.join("\n"));
}

#[test]
fn grain_changes_pixels_within_its_strength() {
    let bytes = std::fs::read(format!("{DATA}/in.png")).unwrap();
    let op = parse::operation(&serde_json::json!({ "type": "grain", "amount": 40 })).unwrap();
    let out = process(bytes.clone(), "in.png", "o.png", &op).unwrap();
    let before = image::load_from_memory(&bytes).unwrap().to_rgba8();
    let after = image::load_from_memory(&out.bytes).unwrap().to_rgba8();
    assert_eq!(before.dimensions(), after.dimensions());
    let strength = 0.4 * 50.0;
    let mut changed = 0;
    for (a, b) in before.pixels().zip(after.pixels()) {
        for c in 0..3 {
            assert!((a[c] as f64 - b[c] as f64).abs() <= strength + 1.0);
        }
        assert_eq!(a[3], b[3]);
        if a != b {
            changed += 1;
        }
    }
    assert!(changed > before.len() / 8, "grain changed only {changed} pixels");
}

/// The same check on photo-sized images kept outside the repository:
/// `IE_BIG_DIR` holds `in.jpg`, `in.png` and `golden.json` made by the same
/// Core oracle. Run with `cargo test -- --ignored`.
#[test]
#[ignore]
fn matches_core_engine_on_large_images() {
    let dir = std::env::var("IE_BIG_DIR").expect("IE_BIG_DIR");
    let cases: Vec<Value> = serde_json::from_str(&std::fs::read_to_string(format!("{dir}/golden.json")).unwrap()).unwrap();
    for case in &cases {
        let input = case["input"].as_str().unwrap();
        let bytes = std::fs::read(format!("{dir}/{input}")).unwrap();
        let ext = input.rsplit('.').next().unwrap();
        let op = parse::operation(&case["op"]).unwrap();
        let out = process(bytes, input, &format!("o.{ext}"), &op).unwrap();
        let sha: String = Sha256::digest(&out.bytes).iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(sha, case["ok"]["sha256"].as_str().unwrap(), "{} / {input}", case["name"]);
    }
}
