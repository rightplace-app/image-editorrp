//! Image processing operations: pixel-level implementations ported from
//! `imageFilters.ts` (the canonical math). Each variant of `ImageOperation`
//! maps to one agent-callable tool.
//!
//! Moved from RightPlace Core (`src-tauri/src/image_process/ops.rs`) into the
//! Applet's Wasm module (docs/proposals/2026-12-17-image-editor-wasm-processing.md).
//! The operation bodies are unchanged. What changed for the in-app build:
//! `ImageOperation` is read by hand (`parse.rs`, no `serde` derive), the two
//! `imageproc` helpers are copied in `draw.rs`, and `grain` takes its noise
//! from the guest's random source instead of `rand::thread_rng`.
//!
//! Design: the `image` crate handles I/O and geometric transforms (rotate,
//! flip, crop, resize). All colour adjustments use manual pixel iteration with
//! the **exact same constants** as the TypeScript source to guarantee
//! pixel-identical output.

use super::draw::{self as drawing, Point};
use fontdue::{Font, FontSettings};
use image::{DynamicImage, GenericImageView, Rgba, RgbaImage};

const FONT_BYTES: &[u8] = include_bytes!("../../fonts/JetBrainsMono-Regular.ttf");

/// Tagged operation enum (`type`), one variant per agent tool; read by `parse.rs`.
#[derive(Debug)]
pub enum ImageOperation {
    // ── Transforms ──
    Rotate {
        angle: f64,
    },
    FlipHorizontal,
    FlipVertical,
    Crop {
        x: u32,
        y: u32,
        width: u32,
        height: u32,
    },
    Resize {
        width: u32,
        height: u32,
        maintain_aspect_ratio: bool,
    },
    Skew {
        shear_x: f64,
        shear_y: f64,
    },

    // ── Adjustments ──
    AdjustBrightness {
        amount: f64,
    },
    AdjustContrast {
        amount: f64,
    },
    AdjustSaturation {
        amount: f64,
    },
    AdjustExposure {
        amount: f64,
    },
    AdjustHue {
        degrees: f64,
    },
    AdjustTemperature {
        amount: f64,
    },
    AdjustHighlights {
        amount: f64,
    },
    AdjustShadows {
        amount: f64,
    },
    AdjustTint {
        amount: f64,
    },
    AdjustLevels {
        black_point: f64,
        white_point: f64,
        gamma: f64,
        channel: String,
    },
    AdjustVibrance {
        amount: f64,
    },
    AdjustCurves {
        /// Control points as [[x,y], ...] where x=input (0-255), y=output (0-255).
        /// Must include at least 2 points. Endpoints (0,0) and (255,255) are added
        /// automatically if missing.
        points: Vec<[f64; 2]>,
        channel: String,
    },

    // ── Effects ──
    Sharpen {
        amount: f64,
    },
    Blur {
        amount: f64,
    },
    NoiseReduction {
        amount: f64,
    },
    Grayscale {
        amount: f64,
    },
    Sepia {
        amount: f64,
    },
    Invert {
        amount: f64,
    },
    Grain {
        amount: f64,
    },
    Vignette {
        amount: f64,
    },
    Fade {
        amount: f64,
    },
    PixelateRegion {
        x: u32,
        y: u32,
        w: u32,
        h: u32,
        block_size: u32,
    },
    BlurRegion {
        x: u32,
        y: u32,
        w: u32,
        h: u32,
        strength: f64,
    },

    // ── Drawing ──
    DrawRect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        corner_radius: Option<f64>,
        fill_color: Option<String>,
        stroke_color: Option<String>,
        stroke_width: Option<f64>,
    },
    DrawEllipse {
        cx: f64,
        cy: f64,
        rx: f64,
        ry: f64,
        fill_color: Option<String>,
        stroke_color: Option<String>,
        stroke_width: Option<f64>,
    },
    DrawLine {
        x1: f64,
        y1: f64,
        x2: f64,
        y2: f64,
        color: String,
        thickness: Option<f64>,
        antialiased: Option<bool>,
    },
    DrawPolygon {
        cx: f64,
        cy: f64,
        radius: f64,
        sides: u32,
        rotation: Option<f64>,
        fill_color: Option<String>,
        stroke_color: Option<String>,
        stroke_width: Option<f64>,
    },
    DrawStar {
        cx: f64,
        cy: f64,
        outer_radius: f64,
        points: u32,
        inner_ratio: Option<f64>,
        rotation: Option<f64>,
        fill_color: Option<String>,
        stroke_color: Option<String>,
        stroke_width: Option<f64>,
    },
    DrawPath {
        commands: Vec<PathCommand>,
        fill_color: Option<String>,
        stroke_color: Option<String>,
        stroke_width: Option<f64>,
    },
    DrawArrow {
        x1: f64,
        y1: f64,
        x2: f64,
        y2: f64,
        color: String,
        thickness: Option<f64>,
        head_size: Option<f64>,
    },
    DrawText {
        x: f64,
        y: f64,
        text: String,
        font_size: f64,
        color: String,
        opacity: Option<f64>,
        alignment: Option<String>,
    },
}

/// SVG-style path command for `drawPath` (tag `type`); read by `parse.rs`.
#[derive(Debug)]
pub enum PathCommand {
    MoveTo {
        x: f64,
        y: f64,
    },
    LineTo {
        x: f64,
        y: f64,
    },
    QuadraticCurveTo {
        cpx: f64,
        cpy: f64,
        x: f64,
        y: f64,
    },
    CubicCurveTo {
        cp1x: f64,
        cp1y: f64,
        cp2x: f64,
        cp2y: f64,
        x: f64,
        y: f64,
    },
    ArcTo {
        rx: f64,
        ry: f64,
        x: f64,
        y: f64,
    },
    ClosePath,
}

// ── Helpers ──────────────────────────────────────────────────────────

/// Copies of the source rows a neighbourhood filter still reads, so the
/// filter can write its output over the image itself instead of into a
/// second full buffer (docs/proposals/2026-12-17-image-editor-wasm-processing.md
/// 7.3). The window holds rows `y - radius ..= y + radius`; a row is copied
/// before the filter writes it, so every read sees the source value.
struct SourceRows {
    width: u32,
    height: u32,
    radius: u32,
    first: u32,
    rows: std::collections::VecDeque<Vec<u8>>,
}

impl SourceRows {
    fn new(img: &RgbaImage, radius: u32, start_y: u32) -> Self {
        let (width, height) = img.dimensions();
        let first = start_y.saturating_sub(radius).min(height);
        let mut rows = Self { width, height, radius, first, rows: Default::default() };
        rows.fill(img, start_y);
        rows
    }

    fn fill(&mut self, img: &RgbaImage, y: u32) {
        let last = y.saturating_add(self.radius).min(self.height.saturating_sub(1));
        let stride = self.width as usize * 4;
        while self.height > 0 && self.first + (self.rows.len() as u32) <= last {
            let row = (self.first + self.rows.len() as u32) as usize;
            self.rows.push_back(img.as_raw()[row * stride..(row + 1) * stride].to_vec());
        }
    }

    /// Call before writing row `y`.
    fn advance_to(&mut self, img: &RgbaImage, y: u32) {
        while self.first + self.radius < y && !self.rows.is_empty() {
            self.rows.pop_front();
            self.first += 1;
        }
        if self.rows.is_empty() {
            self.first = y.saturating_sub(self.radius);
        }
        self.fill(img, y);
    }

    fn get(&self, x: u32, y: u32) -> Rgba<u8> {
        let row = &self.rows[(y - self.first) as usize];
        let i = x as usize * 4;
        Rgba([row[i], row[i + 1], row[i + 2], row[i + 3]])
    }
}

fn clamp(v: f64) -> u8 {
    v.round().max(0.0).min(255.0) as u8
}

/// Detect output format from file extension.
pub(super) fn format_from_path(path: &str) -> String {
    let ext = path.rsplit('.').next().unwrap_or("png").to_lowercase();
    match ext.as_str() {
        "jpg" | "jpeg" => "jpeg".to_string(),
        "webp" => "webp".to_string(),
        "gif" => "gif".to_string(),
        "bmp" => "bmp".to_string(),
        "tiff" | "tif" => "tiff".to_string(),
        _ => "png".to_string(),
    }
}

// ── Public dispatch ──────────────────────────────────────────────────

/// True when `apply` turns the image into RGBA8 before any work, so the
/// decoder may produce RGBA8 straight away (proposal 7.3) with the same
/// result. Mirrors every early return of the operations below that hands
/// back the image unchanged in its own colour type: a zero amount, a blur
/// radius of zero, a block size of 1, an empty path, the 90/180/270 rotations
/// and the operations that keep the colour type (flips, crop, resize).
pub fn converts_to_rgba(op: &ImageOperation) -> bool {
    use ImageOperation as O;
    match op {
        O::Rotate { angle } => {
            let a = ((angle % 360.0) + 360.0) % 360.0;
            !((a - 90.0).abs() < 0.01 || (a - 180.0).abs() < 0.01 || (a - 270.0).abs() < 0.01)
        }
        O::FlipHorizontal | O::FlipVertical | O::Crop { .. } | O::Resize { .. } => false,
        O::Skew { .. } | O::AdjustLevels { .. } | O::AdjustCurves { .. } => true,
        O::AdjustBrightness { amount }
        | O::AdjustContrast { amount }
        | O::AdjustSaturation { amount }
        | O::AdjustExposure { amount }
        | O::AdjustTemperature { amount }
        | O::AdjustHighlights { amount }
        | O::AdjustShadows { amount }
        | O::AdjustTint { amount }
        | O::AdjustVibrance { amount }
        | O::Sharpen { amount }
        | O::NoiseReduction { amount }
        | O::Grayscale { amount }
        | O::Sepia { amount }
        | O::Invert { amount }
        | O::Grain { amount }
        | O::Vignette { amount }
        | O::Fade { amount } => *amount != 0.0,
        O::AdjustHue { degrees } => *degrees != 0.0,
        O::Blur { amount } => *amount != 0.0 && ((amount / 100.0) * 10.0).round() as i32 > 0,
        O::PixelateRegion { block_size, .. } => *block_size > 1,
        O::BlurRegion { strength, .. } => *strength != 0.0,
        O::DrawPath { commands, .. } => !commands.is_empty(),
        O::DrawRect { .. }
        | O::DrawEllipse { .. }
        | O::DrawLine { .. }
        | O::DrawPolygon { .. }
        | O::DrawStar { .. }
        | O::DrawArrow { .. }
        | O::DrawText { .. } => true,
    }
}

pub fn apply(img: DynamicImage, op: &ImageOperation) -> Result<DynamicImage, String> {
    match op {
        // Transforms
        ImageOperation::Rotate { angle } => op_rotate(img, *angle),
        ImageOperation::FlipHorizontal => Ok(img.fliph()),
        ImageOperation::FlipVertical => Ok(img.flipv()),
        ImageOperation::Crop {
            x,
            y,
            width,
            height,
        } => op_crop(img, *x, *y, *width, *height),
        ImageOperation::Resize {
            width,
            height,
            maintain_aspect_ratio,
        } => op_resize(img, *width, *height, *maintain_aspect_ratio),
        ImageOperation::Skew { shear_x, shear_y } => op_skew(img, *shear_x, *shear_y),

        // Adjustments (pixel-level)
        ImageOperation::AdjustBrightness { amount } => op_brightness(img, *amount),
        ImageOperation::AdjustContrast { amount } => op_contrast(img, *amount),
        ImageOperation::AdjustSaturation { amount } => op_saturation(img, *amount),
        ImageOperation::AdjustExposure { amount } => op_exposure(img, *amount),
        ImageOperation::AdjustHue { degrees } => op_hue(img, *degrees),
        ImageOperation::AdjustTemperature { amount } => op_temperature(img, *amount),
        ImageOperation::AdjustHighlights { amount } => op_highlights(img, *amount),
        ImageOperation::AdjustShadows { amount } => op_shadows(img, *amount),
        ImageOperation::AdjustTint { amount } => op_tint(img, *amount),
        ImageOperation::AdjustLevels {
            black_point,
            white_point,
            gamma,
            channel,
        } => op_levels(img, *black_point, *white_point, *gamma, channel),
        ImageOperation::AdjustVibrance { amount } => op_vibrance(img, *amount),
        ImageOperation::AdjustCurves { points, channel } => op_curves(img, points, channel),

        // Effects
        ImageOperation::Sharpen { amount } => op_sharpen(img, *amount),
        ImageOperation::Blur { amount } => op_blur(img, *amount),
        ImageOperation::NoiseReduction { amount } => op_noise_reduction(img, *amount),
        ImageOperation::Grayscale { amount } => op_grayscale(img, *amount),
        ImageOperation::Sepia { amount } => op_sepia(img, *amount),
        ImageOperation::Invert { amount } => op_invert(img, *amount),
        ImageOperation::Grain { amount } => op_grain(img, *amount),
        ImageOperation::Vignette { amount } => op_vignette(img, *amount),
        ImageOperation::Fade { amount } => op_fade(img, *amount),
        ImageOperation::PixelateRegion {
            x,
            y,
            w,
            h,
            block_size,
        } => op_pixelate_region(img, *x, *y, *w, *h, *block_size),
        ImageOperation::BlurRegion {
            x,
            y,
            w,
            h,
            strength,
        } => op_blur_region(img, *x, *y, *w, *h, *strength),

        // Drawing
        ImageOperation::DrawRect {
            x,
            y,
            width,
            height,
            corner_radius,
            fill_color,
            stroke_color,
            stroke_width,
        } => op_draw_rect(
            img,
            *x,
            *y,
            *width,
            *height,
            *corner_radius,
            fill_color.as_deref(),
            stroke_color.as_deref(),
            *stroke_width,
        ),
        ImageOperation::DrawEllipse {
            cx,
            cy,
            rx,
            ry,
            fill_color,
            stroke_color,
            stroke_width,
        } => op_draw_ellipse(
            img,
            *cx,
            *cy,
            *rx,
            *ry,
            fill_color.as_deref(),
            stroke_color.as_deref(),
            *stroke_width,
        ),
        ImageOperation::DrawLine {
            x1,
            y1,
            x2,
            y2,
            color,
            thickness,
            antialiased,
        } => op_draw_line(img, *x1, *y1, *x2, *y2, color, *thickness, *antialiased),
        ImageOperation::DrawPolygon {
            cx,
            cy,
            radius,
            sides,
            rotation,
            fill_color,
            stroke_color,
            stroke_width,
        } => op_draw_polygon(
            img,
            *cx,
            *cy,
            *radius,
            *sides,
            *rotation,
            fill_color.as_deref(),
            stroke_color.as_deref(),
            *stroke_width,
        ),
        ImageOperation::DrawStar {
            cx,
            cy,
            outer_radius,
            points,
            inner_ratio,
            rotation,
            fill_color,
            stroke_color,
            stroke_width,
        } => op_draw_star(
            img,
            *cx,
            *cy,
            *outer_radius,
            *points,
            *inner_ratio,
            *rotation,
            fill_color.as_deref(),
            stroke_color.as_deref(),
            *stroke_width,
        ),
        ImageOperation::DrawPath {
            commands,
            fill_color,
            stroke_color,
            stroke_width,
        } => op_draw_path(
            img,
            commands,
            fill_color.as_deref(),
            stroke_color.as_deref(),
            *stroke_width,
        ),
        ImageOperation::DrawArrow {
            x1,
            y1,
            x2,
            y2,
            color,
            thickness,
            head_size,
        } => op_draw_arrow(img, *x1, *y1, *x2, *y2, color, *thickness, *head_size),
        ImageOperation::DrawText {
            x,
            y,
            text,
            font_size,
            color,
            opacity,
            alignment,
        } => op_draw_text(
            img,
            *x,
            *y,
            text,
            *font_size,
            color,
            *opacity,
            alignment.as_deref(),
        ),
    }
}

// ── Transform implementations ────────────────────────────────────────

fn op_rotate(img: DynamicImage, angle: f64) -> Result<DynamicImage, String> {
    // Special cases for exact 90/180/270
    let a = ((angle % 360.0) + 360.0) % 360.0;
    if (a - 90.0).abs() < 0.01 {
        return Ok(img.rotate90());
    }
    if (a - 180.0).abs() < 0.01 {
        return Ok(img.rotate180());
    }
    if (a - 270.0).abs() < 0.01 {
        return Ok(img.rotate270());
    }

    // Free rotation — matches useImageEditor.ts lines 838-855
    let rgba = img.into_rgba8();
    let (sw, sh) = rgba.dimensions();
    let rad = angle.to_radians();
    let cos_a = rad.cos().abs();
    let sin_a = rad.sin().abs();
    let new_w = (sw as f64 * cos_a + sh as f64 * sin_a).ceil() as u32;
    let new_h = (sw as f64 * sin_a + sh as f64 * cos_a).ceil() as u32;

    let cos_r = rad.cos();
    let sin_r = rad.sin();
    let cx_src = sw as f64 / 2.0;
    let cy_src = sh as f64 / 2.0;
    let cx_dst = new_w as f64 / 2.0;
    let cy_dst = new_h as f64 / 2.0;

    let mut out = RgbaImage::new(new_w, new_h);
    for dy in 0..new_h {
        for dx in 0..new_w {
            let rx = dx as f64 - cx_dst;
            let ry = dy as f64 - cy_dst;
            let sx = rx * cos_r + ry * sin_r + cx_src;
            let sy = -rx * sin_r + ry * cos_r + cy_src;
            let sxi = sx.round() as i64;
            let syi = sy.round() as i64;
            if sxi >= 0 && sxi < sw as i64 && syi >= 0 && syi < sh as i64 {
                out.put_pixel(dx, dy, *rgba.get_pixel(sxi as u32, syi as u32));
            }
        }
    }
    Ok(DynamicImage::ImageRgba8(out))
}

fn op_crop(img: DynamicImage, x: u32, y: u32, w: u32, h: u32) -> Result<DynamicImage, String> {
    let (iw, ih) = img.dimensions();
    if x + w > iw || y + h > ih {
        return Err(format!(
            "Crop region ({},{},{},{}) exceeds image bounds ({}x{})",
            x, y, w, h, iw, ih
        ));
    }
    Ok(img.crop_imm(x, y, w, h))
}

fn op_resize(img: DynamicImage, w: u32, h: u32, maintain: bool) -> Result<DynamicImage, String> {
    if w == 0 || h == 0 {
        return Err("Width and height must be > 0".to_string());
    }
    if maintain {
        Ok(img.resize(w, h, image::imageops::FilterType::Lanczos3))
    } else {
        Ok(img.resize_exact(w, h, image::imageops::FilterType::Lanczos3))
    }
}

fn op_skew(img: DynamicImage, shear_x: f64, shear_y: f64) -> Result<DynamicImage, String> {
    // Matches useImageEditor.ts lines 859-876
    let rgba = img.into_rgba8();
    let (sw, sh) = rgba.dimensions();

    let abs_x = shear_x.abs() * sh as f64;
    let abs_y = shear_y.abs() * sw as f64;
    let out_w = (sw as f64 + abs_x).ceil() as u32;
    let out_h = (sh as f64 + abs_y).ceil() as u32;
    let offset_x = if shear_x < 0.0 { abs_x } else { 0.0 };
    let offset_y = if shear_y < 0.0 { abs_y } else { 0.0 };

    let mut out = RgbaImage::new(out_w, out_h);

    // Inverse mapping: for each dest pixel, find the source pixel.
    // Forward transform: [1, shearX; shearY, 1] * [sx, sy] + [offsetX, offsetY] = [dx, dy]
    // Inverse: solve for [sx, sy]
    let det = 1.0 - shear_x * shear_y;
    if det.abs() < 1e-10 {
        return Err("Degenerate skew (shearX * shearY ≈ 1)".to_string());
    }

    for dy in 0..out_h {
        for dx in 0..out_w {
            let rx = dx as f64 - offset_x;
            let ry = dy as f64 - offset_y;
            let sx = (rx - shear_x * ry) / det;
            let sy = (ry - shear_y * rx) / det;
            let sxi = sx.round() as i64;
            let syi = sy.round() as i64;
            if sxi >= 0 && sxi < sw as i64 && syi >= 0 && syi < sh as i64 {
                out.put_pixel(dx, dy, *rgba.get_pixel(sxi as u32, syi as u32));
            }
        }
    }
    Ok(DynamicImage::ImageRgba8(out))
}

// ── Adjustment implementations ───────────────────────────────────────
// All formulas ported verbatim from imageFilters.ts.

fn op_brightness(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let factor = 1.0 + amount / 100.0;
    for p in rgba.pixels_mut() {
        p[0] = clamp(p[0] as f64 * factor);
        p[1] = clamp(p[1] as f64 * factor);
        p[2] = clamp(p[2] as f64 * factor);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_contrast(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let factor = 1.0 + amount / 100.0;
    for p in rgba.pixels_mut() {
        p[0] = clamp((p[0] as f64 - 128.0) * factor + 128.0);
        p[1] = clamp((p[1] as f64 - 128.0) * factor + 128.0);
        p[2] = clamp((p[2] as f64 - 128.0) * factor + 128.0);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_saturation(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let s = 1.0 + amount / 100.0;
    for p in rgba.pixels_mut() {
        let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64);
        let gray = r * 0.2126 + g * 0.7152 + b * 0.0722;
        p[0] = clamp(gray + (r - gray) * s);
        p[1] = clamp(gray + (g - gray) * s);
        p[2] = clamp(gray + (b - gray) * s);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_exposure(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let factor = 2.0_f64.powf(amount / 100.0);
    for p in rgba.pixels_mut() {
        p[0] = clamp(p[0] as f64 * factor);
        p[1] = clamp(p[1] as f64 * factor);
        p[2] = clamp(p[2] as f64 * factor);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_hue(img: DynamicImage, degrees: f64) -> Result<DynamicImage, String> {
    if degrees == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let rad = degrees.to_radians();
    let cos = rad.cos();
    let sin = rad.sin();
    let m00 = 0.213 + cos * 0.787 - sin * 0.213;
    let m01 = 0.715 - cos * 0.715 - sin * 0.715;
    let m02 = 0.072 - cos * 0.072 + sin * 0.928;
    let m10 = 0.213 - cos * 0.213 + sin * 0.143;
    let m11 = 0.715 + cos * 0.285 + sin * 0.140;
    let m12 = 0.072 - cos * 0.072 - sin * 0.283;
    let m20 = 0.213 - cos * 0.213 - sin * 0.787;
    let m21 = 0.715 - cos * 0.715 + sin * 0.715;
    let m22 = 0.072 + cos * 0.928 + sin * 0.072;
    for p in rgba.pixels_mut() {
        let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64);
        p[0] = clamp(r * m00 + g * m01 + b * m02);
        p[1] = clamp(r * m10 + g * m11 + b * m12);
        p[2] = clamp(r * m20 + g * m21 + b * m22);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_temperature(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let strength = amount / 100.0;
    let r_shift = strength * 20.0;
    let b_shift = -strength * 20.0;
    for p in rgba.pixels_mut() {
        p[0] = clamp(p[0] as f64 + r_shift);
        p[2] = clamp(p[2] as f64 + b_shift);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_highlights(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let strength = amount / 100.0;
    for p in rgba.pixels_mut() {
        let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64);
        let lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255.0;
        let t = (lum - 0.5).max(0.0) * 2.0;
        let blend = t * t;
        let shift = strength * blend * 50.0;
        p[0] = clamp(r + shift);
        p[1] = clamp(g + shift);
        p[2] = clamp(b + shift);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_shadows(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let strength = amount / 100.0;
    for p in rgba.pixels_mut() {
        let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64);
        let lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255.0;
        let t = (1.0 - lum * 2.0).max(0.0);
        let blend = t * t;
        let shift = strength * blend * 50.0;
        p[0] = clamp(r + shift);
        p[1] = clamp(g + shift);
        p[2] = clamp(b + shift);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_tint(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let strength = amount / 100.0;
    let g_shift = -strength * 15.0;
    let rm_shift = strength * 8.0;
    for p in rgba.pixels_mut() {
        p[0] = clamp(p[0] as f64 + rm_shift);
        p[1] = clamp(p[1] as f64 + g_shift);
        p[2] = clamp(p[2] as f64 + rm_shift);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_levels(
    img: DynamicImage,
    black_point: f64,
    white_point: f64,
    gamma: f64,
    channel: &str,
) -> Result<DynamicImage, String> {
    let mut rgba = img.into_rgba8();
    let range = (white_point - black_point).max(1.0);
    let inv_gamma = 1.0 / gamma;
    let channels: Vec<usize> = match channel {
        "r" => vec![0],
        "g" => vec![1],
        "b" => vec![2],
        _ => vec![0, 1, 2],
    };
    for p in rgba.pixels_mut() {
        for &c in &channels {
            let normalized = ((p[c] as f64 - black_point) / range).max(0.0).min(1.0);
            p[c] = clamp(normalized.powf(inv_gamma) * 255.0);
        }
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_vibrance(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let strength = amount / 100.0;
    for p in rgba.pixels_mut() {
        let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64);
        let mx = r.max(g).max(b);
        let mn = r.min(g).min(b);
        let sat = if mx == 0.0 { 0.0 } else { (mx - mn) / mx };
        let boost = strength * (1.0 - sat) * 0.5;
        let avg = (r + g + b) / 3.0;
        p[0] = clamp(r + (r - avg) * boost);
        p[1] = clamp(g + (g - avg) * boost);
        p[2] = clamp(b + (b - avg) * boost);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

/// Monotone cubic spline interpolation (Fritsch-Carlson).
/// Builds a 256-entry LUT from control points.
fn build_curves_lut(points: &[[f64; 2]]) -> [u8; 256] {
    let mut pts = points.to_vec();
    // Ensure endpoints exist
    if pts.is_empty() || pts[0][0] > 0.0 {
        pts.insert(0, [0.0, 0.0]);
    }
    if pts.last().map_or(true, |p| p[0] < 255.0) {
        pts.push([255.0, 255.0]);
    }
    // Sort by x
    pts.sort_by(|a, b| a[0].partial_cmp(&b[0]).unwrap_or(std::cmp::Ordering::Equal));
    // Deduplicate by x
    pts.dedup_by(|a, b| (a[0] - b[0]).abs() < 0.001);

    let n = pts.len();
    if n < 2 {
        let mut lut = [0u8; 256];
        for i in 0..256 {
            lut[i] = i as u8;
        }
        return lut;
    }
    if n == 2 {
        // Linear interpolation
        let mut lut = [0u8; 256];
        let (x0, y0) = (pts[0][0], pts[0][1]);
        let (x1, y1) = (pts[1][0], pts[1][1]);
        let dx = (x1 - x0).max(1.0);
        for i in 0..256 {
            let t = ((i as f64 - x0) / dx).max(0.0).min(1.0);
            lut[i] = (y0 + (y1 - y0) * t).round().max(0.0).min(255.0) as u8;
        }
        return lut;
    }

    // Compute slopes (deltas and secants)
    let mut delta = vec![0.0; n - 1];
    let mut m = vec![0.0; n];
    for i in 0..n - 1 {
        let dx = pts[i + 1][0] - pts[i][0];
        delta[i] = if dx.abs() < 1e-10 {
            0.0
        } else {
            (pts[i + 1][1] - pts[i][1]) / dx
        };
    }
    // Initial tangents
    m[0] = delta[0];
    m[n - 1] = delta[n - 2];
    for i in 1..n - 1 {
        if delta[i - 1].signum() != delta[i].signum()
            || delta[i - 1].abs() < 1e-10
            || delta[i].abs() < 1e-10
        {
            m[i] = 0.0;
        } else {
            m[i] = (delta[i - 1] + delta[i]) / 2.0;
        }
    }
    // Fritsch-Carlson monotonicity
    for i in 0..n - 1 {
        if delta[i].abs() < 1e-10 {
            m[i] = 0.0;
            m[i + 1] = 0.0;
        } else {
            let alpha = m[i] / delta[i];
            let beta = m[i + 1] / delta[i];
            let s = alpha * alpha + beta * beta;
            if s > 9.0 {
                let tau = 3.0 / s.sqrt();
                m[i] = tau * alpha * delta[i];
                m[i + 1] = tau * beta * delta[i];
            }
        }
    }

    // Build LUT via cubic Hermite
    let mut lut = [0u8; 256];
    let mut seg = 0usize;
    for i in 0..256 {
        let x = i as f64;
        while seg < n - 2 && x > pts[seg + 1][0] {
            seg += 1;
        }
        let x0 = pts[seg][0];
        let x1 = pts[seg + 1][0];
        let y0 = pts[seg][1];
        let y1 = pts[seg + 1][1];
        let dx = (x1 - x0).max(1e-10);
        let t = ((x - x0) / dx).max(0.0).min(1.0);
        let t2 = t * t;
        let t3 = t2 * t;
        let h00 = 2.0 * t3 - 3.0 * t2 + 1.0;
        let h10 = t3 - 2.0 * t2 + t;
        let h01 = -2.0 * t3 + 3.0 * t2;
        let h11 = t3 - t2;
        let val = h00 * y0 + h10 * dx * m[seg] + h01 * y1 + h11 * dx * m[seg + 1];
        lut[i] = val.round().max(0.0).min(255.0) as u8;
    }
    lut
}

fn op_curves(
    img: DynamicImage,
    points: &[[f64; 2]],
    channel: &str,
) -> Result<DynamicImage, String> {
    if points.len() < 2 {
        return Err("Curves requires at least 2 control points".to_string());
    }
    let lut = build_curves_lut(points);
    let mut rgba = img.into_rgba8();
    let channels: Vec<usize> = match channel {
        "r" => vec![0],
        "g" => vec![1],
        "b" => vec![2],
        _ => vec![0, 1, 2],
    };
    for p in rgba.pixels_mut() {
        for &c in &channels {
            p[c] = lut[p[c] as usize];
        }
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

// ── Effect implementations ───────────────────────────────────────────

fn op_sharpen(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let (w, h) = rgba.dimensions();
    let strength = amount / 100.0;
    // In place: `src` keeps the source rows the 3x3 window still reads.
    let mut src = SourceRows::new(&rgba, 1, 1);
    for y in 1..h.saturating_sub(1) {
        src.advance_to(&rgba, y);
        for x in 1..w.saturating_sub(1) {
            let center = src.get(x, y);
            let top = src.get(x, y - 1);
            let bot = src.get(x, y + 1);
            let left = src.get(x - 1, y);
            let right = src.get(x + 1, y);
            let op = rgba.get_pixel_mut(x, y);
            for c in 0..3 {
                let cv = center[c] as f64 * 5.0;
                let nv = top[c] as f64 + bot[c] as f64 + left[c] as f64 + right[c] as f64;
                let sharp = cv - nv;
                op[c] = clamp(center[c] as f64 + sharp * strength * 0.25);
            }
        }
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_blur(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let radius = ((amount / 100.0) * 10.0).round() as i32;
    if radius <= 0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let (w, h) = rgba.dimensions();
    // In place: `src` keeps the 2r+1 source rows around the current row.
    let mut src = SourceRows::new(&rgba, radius as u32, 0);
    for y in 0..h {
        src.advance_to(&rgba, y);
        for x in 0..w {
            let mut sr = 0u32;
            let mut sg = 0u32;
            let mut sb = 0u32;
            let mut count = 0u32;
            for dy in -radius..=radius {
                for dx in -radius..=radius {
                    let nx = x as i32 + dx;
                    let ny = y as i32 + dy;
                    if nx >= 0 && nx < w as i32 && ny >= 0 && ny < h as i32 {
                        let p = src.get(nx as u32, ny as u32);
                        sr += p[0] as u32;
                        sg += p[1] as u32;
                        sb += p[2] as u32;
                        count += 1;
                    }
                }
            }
            let op = rgba.get_pixel_mut(x, y);
            op[0] = (sr / count) as u8;
            op[1] = (sg / count) as u8;
            op[2] = (sb / count) as u8;
        }
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_noise_reduction(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let (w, h) = rgba.dimensions();
    let strength = amount / 100.0;
    let threshold = 15.0 + strength * 40.0;
    // In place: `src` keeps the source rows the 3x3 window still reads.
    let mut src = SourceRows::new(&rgba, 1, 1);
    for y in 1..h.saturating_sub(1) {
        src.advance_to(&rgba, y);
        for x in 1..w.saturating_sub(1) {
            let center = src.get(x, y);
            let cr = center[0] as f64;
            let cg = center[1] as f64;
            let cb = center[2] as f64;
            let mut sr = cr;
            let mut sg = cg;
            let mut sb = cb;
            let mut count = 1.0;
            for dy in -1i32..=1 {
                for dx in -1i32..=1 {
                    if dx == 0 && dy == 0 {
                        continue;
                    }
                    let np = src.get((x as i32 + dx) as u32, (y as i32 + dy) as u32);
                    let nr = np[0] as f64;
                    let ng = np[1] as f64;
                    let nb = np[2] as f64;
                    let dist = (nr - cr).abs() + (ng - cg).abs() + (nb - cb).abs();
                    if dist < threshold {
                        sr += nr;
                        sg += ng;
                        sb += nb;
                        count += 1.0;
                    }
                }
            }
            let op = rgba.get_pixel_mut(x, y);
            op[0] = clamp(cr + (sr / count - cr) * strength);
            op[1] = clamp(cg + (sg / count - cg) * strength);
            op[2] = clamp(cb + (sb / count - cb) * strength);
        }
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_grayscale(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let s = amount / 100.0;
    for p in rgba.pixels_mut() {
        let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64);
        let gray = r * 0.2126 + g * 0.7152 + b * 0.0722;
        p[0] = clamp(r + (gray - r) * s);
        p[1] = clamp(g + (gray - g) * s);
        p[2] = clamp(b + (gray - b) * s);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_sepia(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let s = amount / 100.0;
    for p in rgba.pixels_mut() {
        let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64);
        let sr = r * 0.393 + g * 0.769 + b * 0.189;
        let sg = r * 0.349 + g * 0.686 + b * 0.168;
        let sb = r * 0.272 + g * 0.534 + b * 0.131;
        p[0] = clamp(r + (sr - r) * s);
        p[1] = clamp(g + (sg - g) * s);
        p[2] = clamp(b + (sb - b) * s);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_invert(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let s = amount / 100.0;
    for p in rgba.pixels_mut() {
        p[0] = clamp(p[0] as f64 + (255.0 - p[0] as f64 * 2.0) * s);
        p[1] = clamp(p[1] as f64 + (255.0 - p[1] as f64 * 2.0) * s);
        p[2] = clamp(p[2] as f64 + (255.0 - p[2] as f64 * 2.0) * s);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_grain(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let strength = (amount / 100.0) * 50.0;
    let mut rng = super::rng::Rng::from_guest();
    for p in rgba.pixels_mut() {
        let noise = (rng.next_f64() - 0.5) * 2.0 * strength;
        p[0] = clamp(p[0] as f64 + noise);
        p[1] = clamp(p[1] as f64 + noise);
        p[2] = clamp(p[2] as f64 + noise);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_vignette(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let (w, h) = rgba.dimensions();
    let strength = amount / 100.0;
    let cx = w as f64 / 2.0;
    let cy = h as f64 / 2.0;
    let max_dist = (cx * cx + cy * cy).sqrt();
    for y in 0..h {
        for x in 0..w {
            let dx = x as f64 - cx;
            let dy = y as f64 - cy;
            let dist = (dx * dx + dy * dy).sqrt() / max_dist;
            let darken = 1.0 - strength * dist * dist;
            let p = rgba.get_pixel_mut(x, y);
            p[0] = (p[0] as f64 * darken).max(0.0) as u8;
            p[1] = (p[1] as f64 * darken).max(0.0) as u8;
            p[2] = (p[2] as f64 * darken).max(0.0) as u8;
        }
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_fade(img: DynamicImage, amount: f64) -> Result<DynamicImage, String> {
    if amount == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let lift = (amount / 200.0) * 255.0;
    let factor = amount / 200.0;
    for p in rgba.pixels_mut() {
        p[0] = clamp(p[0] as f64 + (lift - p[0] as f64) * factor);
        p[1] = clamp(p[1] as f64 + (lift - p[1] as f64) * factor);
        p[2] = clamp(p[2] as f64 + (lift - p[2] as f64) * factor);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_pixelate_region(
    img: DynamicImage,
    x: u32,
    y: u32,
    w: u32,
    h: u32,
    block_size: u32,
) -> Result<DynamicImage, String> {
    if block_size <= 1 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let (iw, ih) = rgba.dimensions();
    let end_x = (x + w).min(iw);
    let end_y = (y + h).min(ih);
    let bs = block_size;

    let mut by = y;
    while by < end_y {
        let mut bx = x;
        while bx < end_x {
            let max_y = (by + bs).min(end_y);
            let max_x = (bx + bs).min(end_x);
            let mut sr = 0u32;
            let mut sg = 0u32;
            let mut sb = 0u32;
            let mut sa = 0u32;
            let mut count = 0u32;
            for py in by..max_y {
                for px in bx..max_x {
                    let p = rgba.get_pixel(px, py);
                    sr += p[0] as u32;
                    sg += p[1] as u32;
                    sb += p[2] as u32;
                    sa += p[3] as u32;
                    count += 1;
                }
            }
            let avg = Rgba([
                (sr / count) as u8,
                (sg / count) as u8,
                (sb / count) as u8,
                (sa / count) as u8,
            ]);
            for py in by..max_y {
                for px in bx..max_x {
                    rgba.put_pixel(px, py, avg);
                }
            }
            bx += bs;
        }
        by += bs;
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

// ── Drawing helpers ──────────────────────────────────────────────────

/// Parse `#RRGGBB` or `#RRGGBBAA` hex colour string into an Rgba pixel.
fn parse_color(hex: &str) -> Result<Rgba<u8>, String> {
    let hex = hex.strip_prefix('#').unwrap_or(hex);
    match hex.len() {
        6 => {
            let r = u8::from_str_radix(&hex[0..2], 16).map_err(|e| format!("Bad color: {}", e))?;
            let g = u8::from_str_radix(&hex[2..4], 16).map_err(|e| format!("Bad color: {}", e))?;
            let b = u8::from_str_radix(&hex[4..6], 16).map_err(|e| format!("Bad color: {}", e))?;
            Ok(Rgba([r, g, b, 255]))
        }
        8 => {
            let r = u8::from_str_radix(&hex[0..2], 16).map_err(|e| format!("Bad color: {}", e))?;
            let g = u8::from_str_radix(&hex[2..4], 16).map_err(|e| format!("Bad color: {}", e))?;
            let b = u8::from_str_radix(&hex[4..6], 16).map_err(|e| format!("Bad color: {}", e))?;
            let a = u8::from_str_radix(&hex[6..8], 16).map_err(|e| format!("Bad color: {}", e))?;
            Ok(Rgba([r, g, b, a]))
        }
        _ => Err(format!("Color must be #RRGGBB or #RRGGBBAA, got: #{}", hex)),
    }
}

/// Alpha-composite `src` over `dst` (standard Porter-Duff "source over").
fn blend_pixel(dst: &mut Rgba<u8>, src: Rgba<u8>) {
    let sa = src[3] as f64 / 255.0;
    let da = dst[3] as f64 / 255.0;
    let out_a = sa + da * (1.0 - sa);
    if out_a < 1e-10 {
        *dst = Rgba([0, 0, 0, 0]);
        return;
    }
    for c in 0..3 {
        let sc = src[c] as f64 / 255.0;
        let dc = dst[c] as f64 / 255.0;
        let val = (sc * sa + dc * da * (1.0 - sa)) / out_a;
        dst[c] = (val * 255.0).round().max(0.0).min(255.0) as u8;
    }
    dst[3] = (out_a * 255.0).round().max(0.0).min(255.0) as u8;
}

/// Generate regular polygon vertices centered at (cx, cy) with given radius and rotation.
fn regular_polygon_points(
    cx: f64,
    cy: f64,
    radius: f64,
    sides: u32,
    rotation_deg: f64,
) -> Vec<Point<i32>> {
    let rot = rotation_deg.to_radians();
    (0..sides)
        .map(|i| {
            let angle = rot + 2.0 * std::f64::consts::PI * (i as f64) / (sides as f64)
                - std::f64::consts::FRAC_PI_2;
            Point::new(
                (cx + radius * angle.cos()).round() as i32,
                (cy + radius * angle.sin()).round() as i32,
            )
        })
        .collect()
}

/// Generate star vertices (alternating outer/inner points).
fn star_points(
    cx: f64,
    cy: f64,
    outer_r: f64,
    inner_r: f64,
    num_points: u32,
    rotation_deg: f64,
) -> Vec<Point<i32>> {
    let rot = rotation_deg.to_radians();
    let total = num_points * 2;
    (0..total)
        .map(|i| {
            let angle = rot + 2.0 * std::f64::consts::PI * (i as f64) / (total as f64)
                - std::f64::consts::FRAC_PI_2;
            let r = if i % 2 == 0 { outer_r } else { inner_r };
            Point::new(
                (cx + r * angle.cos()).round() as i32,
                (cy + r * angle.sin()).round() as i32,
            )
        })
        .collect()
}

/// Fill a polygon using scanline with alpha blending.
fn fill_polygon_alpha(img: &mut RgbaImage, pts: &[Point<i32>], color: Rgba<u8>) {
    if pts.len() < 3 {
        return;
    }
    let (w, h) = img.dimensions();
    let min_y = pts.iter().map(|p| p.y).min().unwrap().max(0);
    let max_y = pts.iter().map(|p| p.y).max().unwrap().min(h as i32 - 1);
    for y in min_y..=max_y {
        let mut intersections = Vec::new();
        let n = pts.len();
        for i in 0..n {
            let j = (i + 1) % n;
            let (y0, y1) = (pts[i].y, pts[j].y);
            let (x0, x1) = (pts[i].x, pts[j].x);
            if (y0 <= y && y1 > y) || (y1 <= y && y0 > y) {
                let dy = (y1 - y0) as f64;
                if dy.abs() > 1e-10 {
                    let x = x0 as f64 + (y as f64 - y0 as f64) / dy * (x1 - x0) as f64;
                    intersections.push(x);
                }
            }
        }
        intersections.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        for pair in intersections.chunks(2) {
            if pair.len() == 2 {
                let start = (pair[0].ceil() as i32).max(0) as u32;
                let end = (pair[1].floor() as i32).min(w as i32 - 1) as u32;
                for x in start..=end {
                    blend_pixel(img.get_pixel_mut(x, y as u32), color);
                }
            }
        }
    }
}

/// Draw a polygon outline with alpha blending and given thickness.
fn stroke_polygon_alpha(img: &mut RgbaImage, pts: &[Point<i32>], color: Rgba<u8>, thickness: f64) {
    if pts.is_empty() {
        return;
    }
    let n = pts.len();
    for i in 0..n {
        let j = (i + 1) % n;
        draw_thick_line_alpha(
            img,
            pts[i].x as f64,
            pts[i].y as f64,
            pts[j].x as f64,
            pts[j].y as f64,
            color,
            thickness,
        );
    }
}

/// Draw a thick line with alpha blending using perpendicular offset parallelogram fill.
fn draw_thick_line_alpha(
    img: &mut RgbaImage,
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
    color: Rgba<u8>,
    thickness: f64,
) {
    if thickness <= 1.5 {
        // Thin line: use imageproc anti-aliased line and blend
        drawing::draw_antialiased_line_segment_mut(
            img,
            (x1.round() as i32, y1.round() as i32),
            (x2.round() as i32, y2.round() as i32),
            color,
            drawing::interpolate,
        );
        return;
    }
    let dx = x2 - x1;
    let dy = y2 - y1;
    let len = (dx * dx + dy * dy).sqrt();
    if len < 1e-10 {
        return;
    }
    let half = thickness / 2.0;
    let nx = -dy / len * half;
    let ny = dx / len * half;
    let quad = vec![
        Point::new((x1 + nx).round() as i32, (y1 + ny).round() as i32),
        Point::new((x2 + nx).round() as i32, (y2 + ny).round() as i32),
        Point::new((x2 - nx).round() as i32, (y2 - ny).round() as i32),
        Point::new((x1 - nx).round() as i32, (y1 - ny).round() as i32),
    ];
    fill_polygon_alpha(img, &quad, color);
}

/// Fill an ellipse using scanline with alpha blending.
fn fill_ellipse_alpha(img: &mut RgbaImage, cx: f64, cy: f64, rx: f64, ry: f64, color: Rgba<u8>) {
    let (w, h) = img.dimensions();
    let y_min = ((cy - ry).floor() as i32).max(0);
    let y_max = ((cy + ry).ceil() as i32).min(h as i32 - 1);
    for y in y_min..=y_max {
        let dy = (y as f64 - cy) / ry;
        if dy.abs() > 1.0 {
            continue;
        }
        let half_w = rx * (1.0 - dy * dy).sqrt();
        let x_start = ((cx - half_w).ceil() as i32).max(0) as u32;
        let x_end = ((cx + half_w).floor() as i32).min(w as i32 - 1) as u32;
        for x in x_start..=x_end {
            blend_pixel(img.get_pixel_mut(x, y as u32), color);
        }
    }
}

/// Stroke an ellipse outline using parametric sampling with alpha blending.
fn stroke_ellipse_alpha(
    img: &mut RgbaImage,
    cx: f64,
    cy: f64,
    rx: f64,
    ry: f64,
    color: Rgba<u8>,
    thickness: f64,
) {
    let perimeter =
        std::f64::consts::PI * (3.0 * (rx + ry) - ((3.0 * rx + ry) * (rx + 3.0 * ry)).sqrt());
    let steps = (perimeter * 2.0).max(64.0) as usize;
    let mut prev_x = cx + rx;
    let mut prev_y = cy;
    for i in 1..=steps {
        let angle = 2.0 * std::f64::consts::PI * (i as f64) / (steps as f64);
        let cur_x = cx + rx * angle.cos();
        let cur_y = cy + ry * angle.sin();
        draw_thick_line_alpha(img, prev_x, prev_y, cur_x, cur_y, color, thickness);
        prev_x = cur_x;
        prev_y = cur_y;
    }
}

/// Flatten a quadratic bezier into line segments.
fn flatten_quadratic(
    x0: f64,
    y0: f64,
    cpx: f64,
    cpy: f64,
    x1: f64,
    y1: f64,
    out: &mut Vec<Point<i32>>,
) {
    let steps = 16;
    for i in 1..=steps {
        let t = i as f64 / steps as f64;
        let mt = 1.0 - t;
        let x = mt * mt * x0 + 2.0 * mt * t * cpx + t * t * x1;
        let y = mt * mt * y0 + 2.0 * mt * t * cpy + t * t * y1;
        out.push(Point::new(x.round() as i32, y.round() as i32));
    }
}

/// Flatten a cubic bezier into line segments.
fn flatten_cubic(
    x0: f64,
    y0: f64,
    cp1x: f64,
    cp1y: f64,
    cp2x: f64,
    cp2y: f64,
    x1: f64,
    y1: f64,
    out: &mut Vec<Point<i32>>,
) {
    let steps = 24;
    for i in 1..=steps {
        let t = i as f64 / steps as f64;
        let mt = 1.0 - t;
        let x =
            mt * mt * mt * x0 + 3.0 * mt * mt * t * cp1x + 3.0 * mt * t * t * cp2x + t * t * t * x1;
        let y =
            mt * mt * mt * y0 + 3.0 * mt * mt * t * cp1y + 3.0 * mt * t * t * cp2y + t * t * t * y1;
        out.push(Point::new(x.round() as i32, y.round() as i32));
    }
}

fn op_blur_region(
    img: DynamicImage,
    x: u32,
    y: u32,
    w: u32,
    h: u32,
    strength: f64,
) -> Result<DynamicImage, String> {
    if strength == 0.0 {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let (iw, ih) = rgba.dimensions();
    let end_x = (x + w).min(iw);
    let end_y = (y + h).min(ih);
    let radius = ((strength / 100.0) * 10.0).round() as i32;
    if radius <= 0 {
        return Ok(DynamicImage::ImageRgba8(rgba));
    }

    // In place: `src` keeps the source rows around the current region row.
    let mut src = SourceRows::new(&rgba, radius as u32, y);
    for py in y..end_y {
        src.advance_to(&rgba, py);
        for px in x..end_x {
            let mut sr = 0u32;
            let mut sg = 0u32;
            let mut sb = 0u32;
            let mut count = 0u32;
            for dy in -radius..=radius {
                for dx in -radius..=radius {
                    let nx = px as i32 + dx;
                    let ny = py as i32 + dy;
                    if nx >= 0 && nx < iw as i32 && ny >= 0 && ny < ih as i32 {
                        let p = src.get(nx as u32, ny as u32);
                        sr += p[0] as u32;
                        sg += p[1] as u32;
                        sb += p[2] as u32;
                        count += 1;
                    }
                }
            }
            let op = rgba.get_pixel_mut(px, py);
            op[0] = (sr / count) as u8;
            op[1] = (sg / count) as u8;
            op[2] = (sb / count) as u8;
        }
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

// ── Drawing implementations ─────────────────────────────────────────

fn op_draw_rect(
    img: DynamicImage,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    corner_radius: Option<f64>,
    fill_color: Option<&str>,
    stroke_color: Option<&str>,
    stroke_width: Option<f64>,
) -> Result<DynamicImage, String> {
    let mut rgba = img.into_rgba8();
    let cr = corner_radius.unwrap_or(0.0);
    let sw = stroke_width.unwrap_or(1.0);

    if cr <= 0.0 {
        // Sharp-corner rectangle
        let pts = vec![
            Point::new(x.round() as i32, y.round() as i32),
            Point::new((x + w).round() as i32, y.round() as i32),
            Point::new((x + w).round() as i32, (y + h).round() as i32),
            Point::new(x.round() as i32, (y + h).round() as i32),
        ];
        if let Some(fc) = fill_color {
            fill_polygon_alpha(&mut rgba, &pts, parse_color(fc)?);
        }
        if let Some(sc) = stroke_color {
            stroke_polygon_alpha(&mut rgba, &pts, parse_color(sc)?, sw);
        }
    } else {
        // Rounded rectangle — build polygon approximation of rounded corners
        let cr = cr.min(w / 2.0).min(h / 2.0);
        let steps = 8usize; // segments per corner arc
        let mut pts = Vec::new();
        // Corner centers: TL, TR, BR, BL
        let corners = [
            (
                x + cr,
                y + cr,
                std::f64::consts::PI,
                std::f64::consts::FRAC_PI_2 * 3.0,
            ),
            (
                x + w - cr,
                y + cr,
                std::f64::consts::FRAC_PI_2 * 3.0,
                2.0 * std::f64::consts::PI,
            ),
            (x + w - cr, y + h - cr, 0.0, std::f64::consts::FRAC_PI_2),
            (
                x + cr,
                y + h - cr,
                std::f64::consts::FRAC_PI_2,
                std::f64::consts::PI,
            ),
        ];
        for (ccx, ccy, a_start, a_end) in &corners {
            for i in 0..=steps {
                let angle = a_start + (a_end - a_start) * (i as f64) / (steps as f64);
                pts.push(Point::new(
                    (ccx + cr * angle.cos()).round() as i32,
                    (ccy + cr * angle.sin()).round() as i32,
                ));
            }
        }
        if let Some(fc) = fill_color {
            fill_polygon_alpha(&mut rgba, &pts, parse_color(fc)?);
        }
        if let Some(sc) = stroke_color {
            stroke_polygon_alpha(&mut rgba, &pts, parse_color(sc)?, sw);
        }
    }

    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_draw_ellipse(
    img: DynamicImage,
    cx: f64,
    cy: f64,
    rx: f64,
    ry: f64,
    fill_color: Option<&str>,
    stroke_color: Option<&str>,
    stroke_width: Option<f64>,
) -> Result<DynamicImage, String> {
    let mut rgba = img.into_rgba8();
    let sw = stroke_width.unwrap_or(1.0);

    if let Some(fc) = fill_color {
        fill_ellipse_alpha(&mut rgba, cx, cy, rx, ry, parse_color(fc)?);
    }
    if let Some(sc) = stroke_color {
        stroke_ellipse_alpha(&mut rgba, cx, cy, rx, ry, parse_color(sc)?, sw);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_draw_line(
    img: DynamicImage,
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
    color: &str,
    thickness: Option<f64>,
    antialiased: Option<bool>,
) -> Result<DynamicImage, String> {
    let mut rgba = img.into_rgba8();
    let c = parse_color(color)?;
    let t = thickness.unwrap_or(1.0);
    let aa = antialiased.unwrap_or(true);

    if t <= 1.5 && aa {
        drawing::draw_antialiased_line_segment_mut(
            &mut rgba,
            (x1.round() as i32, y1.round() as i32),
            (x2.round() as i32, y2.round() as i32),
            c,
            drawing::interpolate,
        );
    } else {
        draw_thick_line_alpha(&mut rgba, x1, y1, x2, y2, c, t);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_draw_polygon(
    img: DynamicImage,
    cx: f64,
    cy: f64,
    radius: f64,
    sides: u32,
    rotation: Option<f64>,
    fill_color: Option<&str>,
    stroke_color: Option<&str>,
    stroke_width: Option<f64>,
) -> Result<DynamicImage, String> {
    if sides < 3 {
        return Err("Polygon must have at least 3 sides".to_string());
    }
    let mut rgba = img.into_rgba8();
    let rot = rotation.unwrap_or(0.0);
    let sw = stroke_width.unwrap_or(1.0);
    let pts = regular_polygon_points(cx, cy, radius, sides, rot);

    if let Some(fc) = fill_color {
        fill_polygon_alpha(&mut rgba, &pts, parse_color(fc)?);
    }
    if let Some(sc) = stroke_color {
        stroke_polygon_alpha(&mut rgba, &pts, parse_color(sc)?, sw);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_draw_star(
    img: DynamicImage,
    cx: f64,
    cy: f64,
    outer_radius: f64,
    num_points: u32,
    inner_ratio: Option<f64>,
    rotation: Option<f64>,
    fill_color: Option<&str>,
    stroke_color: Option<&str>,
    stroke_width: Option<f64>,
) -> Result<DynamicImage, String> {
    if num_points < 2 {
        return Err("Star must have at least 2 points".to_string());
    }
    let mut rgba = img.into_rgba8();
    let ratio = inner_ratio.unwrap_or(0.4);
    let inner_r = outer_radius * ratio;
    let rot = rotation.unwrap_or(0.0);
    let sw = stroke_width.unwrap_or(1.0);
    let pts = star_points(cx, cy, outer_radius, inner_r, num_points, rot);

    if let Some(fc) = fill_color {
        fill_polygon_alpha(&mut rgba, &pts, parse_color(fc)?);
    }
    if let Some(sc) = stroke_color {
        stroke_polygon_alpha(&mut rgba, &pts, parse_color(sc)?, sw);
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_draw_path(
    img: DynamicImage,
    commands: &[PathCommand],
    fill_color: Option<&str>,
    stroke_color: Option<&str>,
    stroke_width: Option<f64>,
) -> Result<DynamicImage, String> {
    if commands.is_empty() {
        return Ok(img);
    }
    let mut rgba = img.into_rgba8();
    let sw = stroke_width.unwrap_or(1.0);

    // Flatten path commands into polyline segments
    let mut all_points: Vec<Point<i32>> = Vec::new();
    let mut cur_x = 0.0_f64;
    let mut cur_y = 0.0_f64;
    let mut start_x = 0.0_f64;
    let mut start_y = 0.0_f64;

    for cmd in commands {
        match cmd {
            PathCommand::MoveTo { x, y } => {
                cur_x = *x;
                cur_y = *y;
                start_x = *x;
                start_y = *y;
                all_points.push(Point::new(cur_x.round() as i32, cur_y.round() as i32));
            }
            PathCommand::LineTo { x, y } => {
                cur_x = *x;
                cur_y = *y;
                all_points.push(Point::new(cur_x.round() as i32, cur_y.round() as i32));
            }
            PathCommand::QuadraticCurveTo { cpx, cpy, x, y } => {
                flatten_quadratic(cur_x, cur_y, *cpx, *cpy, *x, *y, &mut all_points);
                cur_x = *x;
                cur_y = *y;
            }
            PathCommand::CubicCurveTo {
                cp1x,
                cp1y,
                cp2x,
                cp2y,
                x,
                y,
            } => {
                flatten_cubic(
                    cur_x,
                    cur_y,
                    *cp1x,
                    *cp1y,
                    *cp2x,
                    *cp2y,
                    *x,
                    *y,
                    &mut all_points,
                );
                cur_x = *x;
                cur_y = *y;
            }
            PathCommand::ArcTo { rx, ry, x, y } => {
                // Approximate arc as quadratic bezier through a midpoint
                let mid_x = (cur_x + x) / 2.0;
                let mid_y = (cur_y + y) / 2.0;
                let cpx = mid_x + (ry / rx.max(1e-10)) * (cur_y - y) * 0.5;
                let cpy = mid_y + (rx / ry.max(1e-10)) * (x - cur_x) * 0.5;
                flatten_quadratic(cur_x, cur_y, cpx, cpy, *x, *y, &mut all_points);
                cur_x = *x;
                cur_y = *y;
            }
            PathCommand::ClosePath => {
                all_points.push(Point::new(start_x.round() as i32, start_y.round() as i32));
                cur_x = start_x;
                cur_y = start_y;
            }
        }
    }

    if let Some(fc) = fill_color {
        if all_points.len() >= 3 {
            fill_polygon_alpha(&mut rgba, &all_points, parse_color(fc)?);
        }
    }
    if let Some(sc) = stroke_color {
        let color = parse_color(sc)?;
        for i in 0..all_points.len().saturating_sub(1) {
            draw_thick_line_alpha(
                &mut rgba,
                all_points[i].x as f64,
                all_points[i].y as f64,
                all_points[i + 1].x as f64,
                all_points[i + 1].y as f64,
                color,
                sw,
            );
        }
    }
    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_draw_arrow(
    img: DynamicImage,
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
    color: &str,
    thickness: Option<f64>,
    head_size: Option<f64>,
) -> Result<DynamicImage, String> {
    let mut rgba = img.into_rgba8();
    let c = parse_color(color)?;
    let t = thickness.unwrap_or(2.0);
    let hs = head_size.unwrap_or(t * 5.0);

    // Draw the shaft
    draw_thick_line_alpha(&mut rgba, x1, y1, x2, y2, c, t);

    // Draw the arrowhead as a filled triangle
    let dx = x2 - x1;
    let dy = y2 - y1;
    let len = (dx * dx + dy * dy).sqrt();
    if len < 1e-10 {
        return Ok(DynamicImage::ImageRgba8(rgba));
    }
    let ux = dx / len;
    let uy = dy / len;
    let px = -uy;
    let py = ux;
    let base_x = x2 - ux * hs;
    let base_y = y2 - uy * hs;
    let half = hs * 0.5;
    let head = vec![
        Point::new(x2.round() as i32, y2.round() as i32),
        Point::new(
            (base_x + px * half).round() as i32,
            (base_y + py * half).round() as i32,
        ),
        Point::new(
            (base_x - px * half).round() as i32,
            (base_y - py * half).round() as i32,
        ),
    ];
    fill_polygon_alpha(&mut rgba, &head, c);

    Ok(DynamicImage::ImageRgba8(rgba))
}

fn op_draw_text(
    img: DynamicImage,
    x: f64,
    y: f64,
    text: &str,
    font_size: f64,
    color: &str,
    opacity: Option<f64>,
    alignment: Option<&str>,
) -> Result<DynamicImage, String> {
    let font = Font::from_bytes(FONT_BYTES, FontSettings::default())
        .map_err(|e| format!("Failed to load font: {}", e))?;

    let size = font_size as f32;
    let c = parse_color(color)?;
    let op = opacity.unwrap_or(1.0).max(0.0).min(1.0);

    // Compute total advance width for alignment
    let total_width: f32 = text
        .chars()
        .map(|ch| {
            let (metrics, _) = font.rasterize(ch, size);
            metrics.advance_width
        })
        .sum();

    let align = alignment.unwrap_or("left");
    let start_x = match align {
        "center" => x - (total_width as f64) / 2.0,
        "right" => x - total_width as f64,
        _ => x,
    };

    // Get line metrics for baseline positioning
    let line_metrics = font.horizontal_line_metrics(size);
    let ascent = line_metrics.map(|m| m.ascent).unwrap_or(size * 0.8);

    let mut rgba = img.into_rgba8();
    let (img_w, img_h) = (rgba.width() as i32, rgba.height() as i32);

    let mut cursor_x = start_x;

    for ch in text.chars() {
        let (metrics, bitmap) = font.rasterize(ch, size);

        let gx = cursor_x + metrics.xmin as f64;
        // fontdue: baseline = y, glyph top = y - ascent + ymin
        let gy_top = y - ascent as f64 + metrics.ymin as f64;

        for row in 0..metrics.height {
            for col in 0..metrics.width {
                let px = (gx + col as f64).round() as i32;
                let py = (gy_top + row as f64).round() as i32;

                if px < 0 || py < 0 || px >= img_w || py >= img_h {
                    continue;
                }

                let coverage = bitmap[row * metrics.width + col] as f64 / 255.0;
                if coverage < 1e-3 {
                    continue;
                }

                let alpha = (c[3] as f64 / 255.0) * coverage * op;
                let src = Rgba([
                    c[0],
                    c[1],
                    c[2],
                    (alpha * 255.0).round().max(0.0).min(255.0) as u8,
                ]);
                let dst = rgba.get_pixel_mut(px as u32, py as u32);
                blend_pixel(dst, src);
            }
        }

        cursor_x += metrics.advance_width as f64;
    }

    Ok(DynamicImage::ImageRgba8(rgba))
}
