//! The image engine, run inside the Applet's module. `process` is
//! `cmd_image_process` of Core without the file system: the caller hands the
//! encoded bytes in and writes the bytes out. Decoding and encoding are those
//! of `image::open(input_path)` and `DynamicImage::save(output_path)`: the
//! format comes from each path's extension, the default decoder limits apply,
//! and the encoder converts colour types the way `save` does.

mod draw;
pub mod ops;
pub mod parse;
mod rng;

use image::{DynamicImage, GenericImageView, ImageFormat, ImageReader};
use std::io::Cursor;
use std::path::Path;

pub struct Processed {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    /// `format_from_path(output_path)`, as Core's result reported it.
    pub format: String,
}

/// `image::open(path)` over bytes: the format from the path's extension.
pub fn decode(input: &[u8], input_path: &str) -> Result<DynamicImage, String> {
    let mut reader = ImageReader::new(Cursor::new(input));
    match Path::new(input_path).extension().filter(|e| !e.is_empty()).and_then(|e| e.to_str()) {
        Some(ext) => match ImageFormat::from_extension(ext) {
            Some(format) => reader.set_format(format),
            None => return Err(format!("Failed to open image '{input_path}': The image format could not be determined")),
        },
        None => return Err(format!("Failed to open image '{input_path}': The image format could not be determined")),
    }
    reader.decode().map_err(|e| format!("Failed to open image '{input_path}': {e}"))
}

/// `DynamicImage::save(path)` into memory.
pub fn encode(img: &DynamicImage, output_path: &str) -> Result<Vec<u8>, String> {
    let format = ImageFormat::from_path(output_path).map_err(|e| format!("Failed to save image: {e}"))?;
    let mut out = Cursor::new(Vec::new());
    img.write_to(&mut out, format).map_err(|e| format!("Failed to save image: {e}"))?;
    Ok(out.into_inner())
}

/// Decode, apply one operation, encode for `output_path`.
pub fn process(input: &[u8], input_path: &str, output_path: &str, operation: &ops::ImageOperation) -> Result<Processed, String> {
    let img = decode(input, input_path)?;
    let processed = ops::apply(img, operation)?;
    let bytes = encode(&processed, output_path)?;
    let (width, height) = processed.dimensions();
    Ok(Processed { bytes, width, height, format: ops::format_from_path(output_path) })
}

#[cfg(test)]
mod tests;
