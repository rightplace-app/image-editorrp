//! `saveImage` with about 4.5 MB of bytes as a JSON number array (the 16 MiB
//! params limit), written into the Resource's folder in 64 KiB pieces, through the same input-to-reply function its wasm export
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

#[test]
fn a_4_5_mb_number_array_saves_within_the_module_budget() {
    let size: usize = 4_500_000;
    let export = RP_EXPORTS.iter().find(|(verb, _)| *verb == "saveImage").unwrap().1;
    let mut input = String::from(r#"{"scope":{"appletId":"@rightplace/image-editor","resourceId":"R1","realm":"shared"},"params":{"path":"a.png","data":["#);
    for i in 0..size {
        if i > 0 {
            input.push(',');
        }
        input.push_str(&((i * 7919) % 256).to_string());
    }
    input.push_str("]}}");
    let input = input.into_bytes();
    assert!(input.len() > 15 * MIB && input.len() <= 16 * MIB, "{}", input.len());
    set_op_handler(move |op, _params| {
        Ok(match op {
            "localFs.openResourceRoot" => json!({ "rootGrantId": "G" }),
            "localFs.resourceRoot.leaseFile" => json!({ "leaseId": "L1" }),
            "localFs.beginWrite" => json!({ "sessionId": "W1" }),
            _ => Value::Null,
        })
    });
    let (reply, peak) = measure_peak(|| export(&input));
    assert_eq!(serde_json::from_slice::<Value>(&reply).unwrap(), json!({ "ok": null }));
    let total = input.len() + peak;
    eprintln!("input {} MiB, peak above input {} MiB", input.len() / MIB, peak / MIB);
    // Half the budget, leaving room for allocator fragmentation.
    assert!(total < 64 * MIB, "{total}");
}
