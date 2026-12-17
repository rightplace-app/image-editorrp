// ── Pixel-level image filter functions ────────────────────────────────
// Pure functions that operate on ImageData. Each mutates in place for
// performance and short-circuits when amount === 0.

// ── Formerly CSS-tier (now pixel for WKWebView compat) ───────────────

export function applyBrightness(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const factor = 1 + amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.min(255, Math.max(0, d[i] * factor));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] * factor));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] * factor));
  }
}

export function applyContrast(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const factor = 1 + amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.min(255, Math.max(0, (d[i] - 128) * factor + 128));
    d[i + 1] = Math.min(255, Math.max(0, (d[i + 1] - 128) * factor + 128));
    d[i + 2] = Math.min(255, Math.max(0, (d[i + 2] - 128) * factor + 128));
  }
}

export function applySaturate(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const s = 1 + amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    const gray = d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722;
    d[i] = Math.min(255, Math.max(0, gray + (d[i] - gray) * s));
    d[i + 1] = Math.min(255, Math.max(0, gray + (d[i + 1] - gray) * s));
    d[i + 2] = Math.min(255, Math.max(0, gray + (d[i + 2] - gray) * s));
  }
}

export function applyGrayscale(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const s = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    const gray = d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722;
    d[i] = d[i] + (gray - d[i]) * s;
    d[i + 1] = d[i + 1] + (gray - d[i + 1]) * s;
    d[i + 2] = d[i + 2] + (gray - d[i + 2]) * s;
  }
}

export function applyHueRotate(data: ImageData, degrees: number): void {
  if (degrees === 0) return;
  const d = data.data;
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Standard hue-rotation matrix
  const m00 = 0.213 + cos * 0.787 - sin * 0.213;
  const m01 = 0.715 - cos * 0.715 - sin * 0.715;
  const m02 = 0.072 - cos * 0.072 + sin * 0.928;
  const m10 = 0.213 - cos * 0.213 + sin * 0.143;
  const m11 = 0.715 + cos * 0.285 + sin * 0.140;
  const m12 = 0.072 - cos * 0.072 - sin * 0.283;
  const m20 = 0.213 - cos * 0.213 - sin * 0.787;
  const m21 = 0.715 - cos * 0.715 + sin * 0.715;
  const m22 = 0.072 + cos * 0.928 + sin * 0.072;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i],
      g = d[i + 1],
      b = d[i + 2];
    d[i] = Math.min(255, Math.max(0, r * m00 + g * m01 + b * m02));
    d[i + 1] = Math.min(255, Math.max(0, r * m10 + g * m11 + b * m12));
    d[i + 2] = Math.min(255, Math.max(0, r * m20 + g * m21 + b * m22));
  }
}

export function applySepia(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const s = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i],
      g = d[i + 1],
      b = d[i + 2];
    const sr = r * 0.393 + g * 0.769 + b * 0.189;
    const sg = r * 0.349 + g * 0.686 + b * 0.168;
    const sb = r * 0.272 + g * 0.534 + b * 0.131;
    d[i] = Math.min(255, r + (sr - r) * s);
    d[i + 1] = Math.min(255, g + (sg - g) * s);
    d[i + 2] = Math.min(255, b + (sb - b) * s);
  }
}

export function applyInvert(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const s = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i] + (255 - d[i] * 2) * s;
    d[i + 1] = d[i + 1] + (255 - d[i + 1] * 2) * s;
    d[i + 2] = d[i + 2] + (255 - d[i + 2] * 2) * s;
  }
}

// ── Original pixel-tier filters ──────────────────────────────────────

export function applyExposure(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const factor = Math.pow(2, amount / 100);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.min(255, d[i] * factor);
    d[i + 1] = Math.min(255, d[i + 1] * factor);
    d[i + 2] = Math.min(255, d[i + 2] * factor);
  }
}

export function applyHighlights(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const strength = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
    // Smooth blend — only affect luminance > 0.5
    const t = Math.max(0, (lum - 0.5) * 2);
    const blend = t * t; // quadratic falloff
    const shift = strength * blend * 50;
    d[i] = Math.min(255, Math.max(0, d[i] + shift));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + shift));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + shift));
  }
}

export function applyShadows(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const strength = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
    // Only affect luminance < 0.5
    const t = Math.max(0, 1 - lum * 2);
    const blend = t * t;
    const shift = strength * blend * 50;
    d[i] = Math.min(255, Math.max(0, d[i] + shift));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + shift));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + shift));
  }
}

export function applyVibrance(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const strength = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i],
      g = d[i + 1],
      b = d[i + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    // Boost more for low-saturation pixels
    const boost = strength * (1 - sat) * 0.5;
    const avg = (r + g + b) / 3;
    d[i] = Math.min(255, Math.max(0, r + (r - avg) * boost));
    d[i + 1] = Math.min(255, Math.max(0, g + (g - avg) * boost));
    d[i + 2] = Math.min(255, Math.max(0, b + (b - avg) * boost));
  }
}

export function applyTemperature(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const strength = amount / 100;
  const rShift = strength * 20;
  const bShift = -strength * 20;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.min(255, Math.max(0, d[i] + rShift));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + bShift));
  }
}

export function applyTint(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const strength = amount / 100;
  // Positive = magenta (add R+B, reduce G), negative = green (add G, reduce R+B)
  const gShift = -strength * 15;
  const rmShift = strength * 8;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.min(255, Math.max(0, d[i] + rmShift));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + gShift));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + rmShift));
  }
}

export function applySharpen(
  data: ImageData,
  amount: number,
  width: number,
): void {
  if (amount === 0) return;
  const d = data.data;
  const h = data.height;
  const strength = amount / 100;
  // 3x3 unsharp mask kernel
  const copy = new Uint8ClampedArray(d);
  const w4 = width * 4;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const center = copy[idx + c] * 5;
        const neighbors =
          copy[idx - w4 + c] +
          copy[idx + w4 + c] +
          copy[idx - 4 + c] +
          copy[idx + 4 + c];
        const sharp = center - neighbors;
        d[idx + c] = Math.min(
          255,
          Math.max(0, copy[idx + c] + sharp * strength * 0.25),
        );
      }
    }
  }
}

export function applyGrain(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const strength = (amount / 100) * 50;
  for (let i = 0; i < d.length; i += 4) {
    // Box-Muller approximation with simple pseudo-random
    const noise = (Math.random() - 0.5) * 2 * strength;
    d[i] = Math.min(255, Math.max(0, d[i] + noise));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + noise));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + noise));
  }
}

export function applyVignette(
  data: ImageData,
  amount: number,
  width: number,
  height: number,
): void {
  if (amount === 0) return;
  const d = data.data;
  const strength = amount / 100;
  const cx = width / 2;
  const cy = height / 2;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) / maxDist;
      const darken = 1 - strength * dist * dist;
      d[idx] = Math.max(0, d[idx] * darken);
      d[idx + 1] = Math.max(0, d[idx + 1] * darken);
      d[idx + 2] = Math.max(0, d[idx + 2] * darken);
    }
  }
}

export function applyFade(data: ImageData, amount: number): void {
  if (amount === 0) return;
  const d = data.data;
  const lift = (amount / 200) * 255;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.min(255, d[i] + (lift - d[i]) * (amount / 200));
    d[i + 1] = Math.min(255, d[i + 1] + (lift - d[i + 1]) * (amount / 200));
    d[i + 2] = Math.min(255, d[i + 2] + (lift - d[i + 2]) * (amount / 200));
  }
}

export function applyBoxBlur(
  data: ImageData,
  amount: number,
  width: number,
): void {
  if (amount === 0) return;
  const d = data.data;
  const h = data.height;
  const radius = Math.round((amount / 100) * 10);
  if (radius <= 0) return;
  const copy = new Uint8ClampedArray(d);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0,
        g = 0,
        b = 0,
        count = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < h) {
            const ni = (ny * width + nx) * 4;
            r += copy[ni];
            g += copy[ni + 1];
            b += copy[ni + 2];
            count++;
          }
        }
      }
      const idx = (y * width + x) * 4;
      d[idx] = r / count;
      d[idx + 1] = g / count;
      d[idx + 2] = b / count;
    }
  }
}

export function applyNoiseReduction(
  data: ImageData,
  amount: number,
  width: number,
): void {
  if (amount === 0) return;
  const d = data.data;
  const h = data.height;
  const strength = amount / 100;
  // Edge-preserving denoise: average neighbors only within color threshold
  const threshold = 15 + strength * 40; // color distance threshold
  const copy = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      const cr = copy[idx],
        cg = copy[idx + 1],
        cb = copy[idx + 2];
      let sr = cr,
        sg = cg,
        sb = cb,
        count = 1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const ni = ((y + dy) * width + (x + dx)) * 4;
          const nr = copy[ni],
            ng = copy[ni + 1],
            nb = copy[ni + 2];
          const dist =
            Math.abs(nr - cr) + Math.abs(ng - cg) + Math.abs(nb - cb);
          if (dist < threshold) {
            sr += nr;
            sg += ng;
            sb += nb;
            count++;
          }
        }
      }
      d[idx] = cr + ((sr / count - cr) * strength);
      d[idx + 1] = cg + ((sg / count - cg) * strength);
      d[idx + 2] = cb + ((sb / count - cb) * strength);
    }
  }
}

// ── Pixelate ─────────────────────────────────────────────────────────

export function applyPixelate(
  data: ImageData,
  blockSize: number,
): void {
  if (blockSize <= 1) return;
  const d = data.data;
  const w = data.width;
  const h = data.height;
  const bs = Math.round(blockSize);

  for (let by = 0; by < h; by += bs) {
    for (let bx = 0; bx < w; bx += bs) {
      let r = 0, g = 0, b = 0, a = 0, count = 0;
      const maxY = Math.min(by + bs, h);
      const maxX = Math.min(bx + bs, w);
      for (let y = by; y < maxY; y++) {
        for (let x = bx; x < maxX; x++) {
          const i = (y * w + x) * 4;
          r += d[i];
          g += d[i + 1];
          b += d[i + 2];
          a += d[i + 3];
          count++;
        }
      }
      r = Math.round(r / count);
      g = Math.round(g / count);
      b = Math.round(b / count);
      a = Math.round(a / count);
      for (let y = by; y < maxY; y++) {
        for (let x = bx; x < maxX; x++) {
          const i = (y * w + x) * 4;
          d[i] = r;
          d[i + 1] = g;
          d[i + 2] = b;
          d[i + 3] = a;
        }
      }
    }
  }
}

// ── Curves ──────────────────────────────────────────────────────────

export function applyCurvesLUT(
  data: ImageData,
  lut: Uint8Array,         // 256 entries: input → output mapping
  channel: "all" | "r" | "g" | "b" = "all",
): void {
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    if (channel === "all" || channel === "r") d[i] = lut[d[i]];
    if (channel === "all" || channel === "g") d[i + 1] = lut[d[i + 1]];
    if (channel === "all" || channel === "b") d[i + 2] = lut[d[i + 2]];
  }
}

// ── Levels ───────────────────────────────────────────────────────────

export function applyLevels(
  data: ImageData,
  blackPoint: number,  // 0-255
  whitePoint: number,  // 0-255
  gamma: number,       // 0.1-3.0
  channel: "all" | "r" | "g" | "b" = "all",
): void {
  const d = data.data;
  const range = Math.max(1, whitePoint - blackPoint);
  const invGamma = 1 / gamma;
  for (let i = 0; i < d.length; i += 4) {
    const channels = channel === "all" ? [0, 1, 2]
      : channel === "r" ? [0] : channel === "g" ? [1] : [2];
    for (const c of channels) {
      const normalized = Math.max(0, Math.min(1, (d[i + c] - blackPoint) / range));
      d[i + c] = Math.min(255, Math.max(0, Math.pow(normalized, invGamma) * 255));
    }
  }
}

export function computeHistogram(data: ImageData): {
  luminance: Uint32Array;
  red: Uint32Array;
  green: Uint32Array;
  blue: Uint32Array;
} {
  const lum = new Uint32Array(256);
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = Math.round(d[i] * 0.2126 + d[i+1] * 0.7152 + d[i+2] * 0.0722);
    lum[l]++;
    r[d[i]]++;
    g[d[i+1]]++;
    b[d[i+2]]++;
  }
  return { luminance: lum, red: r, green: g, blue: b };
}

/** Check if any adjustment is non-zero (all are now pixel-tier) */
export function hasAnyAdjustment(a: {
  brightness: number;
  contrast: number;
  saturate: number;
  grayscale: number;
  hueRotate: number;
  sepia: number;
  invert: number;
  highlights: number;
  shadows: number;
  exposure: number;
  vibrance: number;
  temperature: number;
  tint: number;
  sharpen: number;
  grain: number;
  vignette: number;
  fade: number;
  boxBlur: number;
  noiseReduction: number;
  blur: number;
}): boolean {
  return (
    a.brightness !== 0 ||
    a.contrast !== 0 ||
    a.saturate !== 0 ||
    a.grayscale !== 0 ||
    a.hueRotate !== 0 ||
    a.sepia !== 0 ||
    a.invert !== 0 ||
    a.highlights !== 0 ||
    a.shadows !== 0 ||
    a.exposure !== 0 ||
    a.vibrance !== 0 ||
    a.temperature !== 0 ||
    a.tint !== 0 ||
    a.sharpen !== 0 ||
    a.grain !== 0 ||
    a.vignette !== 0 ||
    a.fade !== 0 ||
    a.boxBlur !== 0 ||
    a.noiseReduction !== 0 ||
    a.blur !== 0
  );
}
