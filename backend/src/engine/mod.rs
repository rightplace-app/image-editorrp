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

/// `image::open(path)` over bytes: the format from the path's extension, the
/// default limits with the decoded size reserved (`ImageReader::decode`).
/// With `rgba`, an RGB8 image comes out as RGBA8 without a
/// second full buffer: it is read into the front three quarters of an
/// RGBA-sized buffer and spread out in place from the end (proposal 7.3).
/// Only for an operation that converts to RGBA8 anyway
/// (`ops::converts_to_rgba`), so the result is the same.
fn decode(input: &[u8], input_path: &str, rgba: bool) -> Result<DynamicImage, String> {
    use image::ImageDecoder;
    let mut reader = ImageReader::new(Cursor::new(input));
    match Path::new(input_path).extension().filter(|e| !e.is_empty()).and_then(|e| e.to_str()) {
        Some(ext) => match ImageFormat::from_extension(ext) {
            Some(format) => reader.set_format(format),
            None => return Err(format!("Failed to open image '{input_path}': The image format could not be determined")),
        },
        None => return Err(format!("Failed to open image '{input_path}': The image format could not be determined")),
    }
    let failed = |e: image::ImageError| format!("Failed to open image '{input_path}': {e}");
    let mut decoder = reader.into_decoder().map_err(failed)?;
    let mut limits = image::Limits::default();
    limits.reserve(decoder.total_bytes()).map_err(failed)?;
    decoder.set_limits(limits).map_err(failed)?;
    if !rgba || decoder.color_type() != image::ColorType::Rgb8 {
        return DynamicImage::from_decoder(decoder).map_err(failed);
    }
    let (width, height) = decoder.dimensions();
    let pixels = width as usize * height as usize;
    let mut buf = vec![0u8; pixels * 4];
    decoder.read_image(&mut buf[..pixels * 3]).map_err(failed)?;
    for i in (0..pixels).rev() {
        let (r, g, b) = (buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]);
        buf[i * 4..i * 4 + 4].copy_from_slice(&[r, g, b, 255]);
    }
    image::RgbaImage::from_raw(width, height, buf)
        .map(DynamicImage::ImageRgba8)
        .ok_or_else(|| format!("Failed to open image '{input_path}': the decoded size does not match"))
}

/// `DynamicImage::save(path)` into memory. For JPEG from RGBA, `save` first
/// makes an RGB copy of the whole image (`make_compatible_img`); the JPEG
/// encoder reads RGBA itself and ignores alpha, which gives the same file
/// without that copy (proposal 7.3; the engine tests compare the bytes).
pub fn encode(img: &DynamicImage, output_path: &str) -> Result<Vec<u8>, String> {
    let format = ImageFormat::from_path(output_path).map_err(|e| format!("Failed to save image: {e}"))?;
    let mut out = Cursor::new(Vec::new());
    match (format, img) {
        (ImageFormat::Jpeg, DynamicImage::ImageRgba8(rgba)) => image::codecs::jpeg::JpegEncoder::new(&mut out)
            .encode_image(rgba)
            .map_err(|e| format!("Failed to save image: {e}"))?,
        _ => img.write_to(&mut out, format).map_err(|e| format!("Failed to save image: {e}"))?,
    }
    Ok(out.into_inner())
}

/// Decode, apply one operation, encode for `output_path`. The encoded input
/// is dropped once decoded.
pub fn process(input: Vec<u8>, input_path: &str, output_path: &str, operation: &ops::ImageOperation) -> Result<Processed, String> {
    let img = decode(&input, input_path, ops::converts_to_rgba(operation))?;
    drop(input);
    let processed = ops::apply(img, operation)?;
    let bytes = encode(&processed, output_path)?;
    let (width, height) = processed.dimensions();
    Ok(Processed { bytes, width, height, format: ops::format_from_path(output_path) })
}

#[cfg(test)]
mod tests;
