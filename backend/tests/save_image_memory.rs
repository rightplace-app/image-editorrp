//! `saveImage` with about 4.5 MB of bytes as a JSON number array (the 16 MiB
//! params limit), through the same input-to-reply function its wasm export
//! runs (`RP_EXPORTS`). The peak heap, input buffer included, must stay far
//! under the module's 128 MiB budget: a `Value` array alone needed more than
//! 216 MB on wasm32. Own test binary, one test, so the counting allocator
//! sees only this call.

use image_editor_methods::RP_EXPORTS;
use rp_applet_guest::testing::{measure_peak, set_op_handler, CountingAllocator};
use serde_json::{json, Value};

#[global_allocator]
static HEAP: CountingAllocator = CountingAllocator;

const MIB: usize = 1024 * 1024;

fn decoded_len(base64: &str) -> usize {
    base64.len() / 4 * 3 - base64.bytes().rev().take_while(|b| *b == b'=').count()
}

#[test]
fn a_4_5_mb_number_array_saves_within_the_module_budget() {
    let size: usize = 4_500_000;
    let export = RP_EXPORTS.iter().find(|(verb, _)| *verb == "saveImage").unwrap().1;
    let mut input = String::from(r#"{"scope":{"appletId":"@rightplace/image-editor","resourceId":"R1","realm":"shared"},"params":{"path":"/img/a.png","basePath":"/img","data":["#);
    for i in 0..size {
        if i > 0 {
            input.push(',');
        }
        input.push_str(&((i * 7919) % 256).to_string());
    }
    input.push_str("]}}");
    let input = input.into_bytes();
    assert!(input.len() > 15 * MIB && input.len() <= 16 * MIB, "{}", input.len());
    let mut written = 0usize;
    set_op_handler(move |op, params| {
        Ok(match op {
            "files.beginArtifact" => json!({ "artifactId": "A1", "writeSessionId": "W1", "bytesWritten": 0 }),
            "files.appendArtifact" => {
                written += decoded_len(params["dataBase64"].as_str().unwrap());
                json!({ "bytesWritten": written })
            }
            "files.commitArtifact" => json!({ "artifactId": "A1", "byteLength": written }),
            _ => json!({ "byteLength": written }),
        })
    });
    let (reply, peak) = measure_peak(|| export(&input));
    assert_eq!(serde_json::from_slice::<Value>(&reply).unwrap(), json!({ "ok": null }));
    let total = input.len() + peak;
    eprintln!("input {} MiB, peak above input {} MiB", input.len() / MIB, peak / MIB);
    // Half the budget, leaving room for allocator fragmentation.
    assert!(total < 64 * MIB, "{total}");
}
