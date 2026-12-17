//! The two `imageproc` 0.25.1 drawing helpers `ops.rs` uses, copied so the
//! module does not depend on `imageproc` (whose `wasm32` manifest pulls
//! `getrandom` with `wasm-bindgen`, which the runner refuses). Bodies are
//! those of `imageproc::drawing::line` and `imageproc::pixelops`, specialised
//! to `Rgba<u8>`.
//!
//! imageproc is licensed MIT; see `../../../licenses/imageproc-MIT.txt`.

use image::{GenericImage, Pixel, Rgba};
use std::mem::swap;

/// A 2d point (`imageproc::point::Point`).
#[derive(Debug, Copy, Clone, PartialEq, Eq)]
pub struct Point<T> {
    pub x: T,
    pub y: T,
}

impl<T> Point<T> {
    pub fn new(x: T, y: T) -> Point<T> {
        Point { x, y }
    }
}

/// `imageproc::definitions::Clamp<f32> for u8`.
fn clamp_f32(x: f32) -> u8 {
    if x < u8::MAX as f32 {
        if x > u8::MIN as f32 {
            x as u8
        } else {
            u8::MIN
        }
    } else {
        u8::MAX
    }
}

/// `imageproc::pixelops::interpolate`: `weighted_sum(left, right, w, 1 - w)`.
pub fn interpolate(left: Rgba<u8>, right: Rgba<u8>, left_weight: f32) -> Rgba<u8> {
    let right_weight = 1.0 - left_weight;
    left.map2(&right, |p, q| clamp_f32(p as f32 * left_weight + q as f32 * right_weight))
}

/// `imageproc::drawing::draw_antialiased_line_segment_mut` (Xiaolin Wu).
pub fn draw_antialiased_line_segment_mut<I, B>(image: &mut I, start: (i32, i32), end: (i32, i32), color: I::Pixel, blend: B)
where
    I: GenericImage,
    B: Fn(I::Pixel, I::Pixel, f32) -> I::Pixel,
{
    let (mut x0, mut y0) = (start.0, start.1);
    let (mut x1, mut y1) = (end.0, end.1);

    let is_steep = (y1 - y0).abs() > (x1 - x0).abs();

    if is_steep {
        if y0 > y1 {
            swap(&mut x0, &mut x1);
            swap(&mut y0, &mut y1);
        }
        let plotter = Plotter { image, transform: |x, y| (y, x), blend };
        plot_wu_line(plotter, (y0, x0), (y1, x1), color);
    } else {
        if x0 > x1 {
            swap(&mut x0, &mut x1);
            swap(&mut y0, &mut y1);
        }
        let plotter = Plotter { image, transform: |x, y| (x, y), blend };
        plot_wu_line(plotter, (x0, y0), (x1, y1), color);
    };
}

fn plot_wu_line<I, T, B>(mut plotter: Plotter<'_, I, T, B>, start: (i32, i32), end: (i32, i32), color: I::Pixel)
where
    I: GenericImage,
    T: Fn(i32, i32) -> (i32, i32),
    B: Fn(I::Pixel, I::Pixel, f32) -> I::Pixel,
{
    let dx = end.0 - start.0;
    let dy = end.1 - start.1;
    let gradient = dy as f32 / dx as f32;
    let mut fy = start.1 as f32;

    for x in start.0..(end.0 + 1) {
        plotter.plot(x, fy as i32, color, 1.0 - fy.fract());
        plotter.plot(x, fy as i32 + 1, color, fy.fract());
        fy += gradient;
    }
}

struct Plotter<'a, I, T, B>
where
    I: GenericImage,
    T: Fn(i32, i32) -> (i32, i32),
    B: Fn(I::Pixel, I::Pixel, f32) -> I::Pixel,
{
    image: &'a mut I,
    transform: T,
    blend: B,
}

impl<I, T, B> Plotter<'_, I, T, B>
where
    I: GenericImage,
    T: Fn(i32, i32) -> (i32, i32),
    B: Fn(I::Pixel, I::Pixel, f32) -> I::Pixel,
{
    fn in_bounds(&self, x: i32, y: i32) -> bool {
        x >= 0 && x < self.image.width() as i32 && y >= 0 && y < self.image.height() as i32
    }

    fn plot(&mut self, x: i32, y: i32, line_color: I::Pixel, line_weight: f32) {
        let (x_trans, y_trans) = (self.transform)(x, y);
        if self.in_bounds(x_trans, y_trans) {
            let original = self.image.get_pixel(x_trans as u32, y_trans as u32);
            let blended = (self.blend)(line_color, original, line_weight);
            self.image.put_pixel(x_trans as u32, y_trans as u32, blended);
        }
    }
}
