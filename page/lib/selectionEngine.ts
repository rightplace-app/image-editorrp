// ── Selection Engine ─────────────────────────────────────────────────
// Creates and manipulates pixel masks for selection tools.
// Mask values: 0 = unselected, 255 = fully selected.

/** Build rectangular selection mask. */
export function createRectSelection(
  width: number, height: number,
  x: number, y: number, w: number, h: number,
  feather: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(width, Math.round(x + w));
  const y1 = Math.min(height, Math.round(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      mask[py * width + px] = 255;
    }
  }
  if (feather > 0) return featherSelection(mask, width, height, feather);
  return mask;
}

/** Build elliptical selection mask. */
export function createEllipseSelection(
  width: number, height: number,
  cx: number, cy: number, rx: number, ry: number,
  feather: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const x0 = Math.max(0, Math.floor(cx - rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const x1 = Math.min(width, Math.ceil(cx + rx));
  const y1 = Math.min(height, Math.ceil(cy + ry));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const dx = px - cx;
      const dy = py - cy;
      if ((dx * dx) / rx2 + (dy * dy) / ry2 <= 1) {
        mask[py * width + px] = 255;
      }
    }
  }
  if (feather > 0) return featherSelection(mask, width, height, feather);
  return mask;
}

/** Build polygon/lasso selection mask from point array using scanline fill. */
export function createPolygonSelection(
  width: number, height: number,
  points: { x: number; y: number }[],
  feather: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  if (points.length < 3) return mask;

  // Scanline fill
  let minY = height, maxY = 0;
  for (const p of points) {
    if (p.y < minY) minY = Math.floor(p.y);
    if (p.y > maxY) maxY = Math.ceil(p.y);
  }
  minY = Math.max(0, minY);
  maxY = Math.min(height - 1, maxY);

  for (let y = minY; y <= maxY; y++) {
    const intersections: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        const t = (y - a.y) / (b.y - a.y);
        intersections.push(a.x + t * (b.x - a.x));
      }
    }
    intersections.sort((a, b) => a - b);
    for (let i = 0; i < intersections.length - 1; i += 2) {
      const x0 = Math.max(0, Math.round(intersections[i]));
      const x1 = Math.min(width - 1, Math.round(intersections[i + 1]));
      for (let x = x0; x <= x1; x++) {
        mask[y * width + x] = 255;
      }
    }
  }

  if (feather > 0) return featherSelection(mask, width, height, feather);
  return mask;
}

/** Magic wand — scanline flood fill to build selection mask based on color similarity.
 *  Uses span-based approach: stack holds horizontal spans instead of individual pixels,
 *  reducing stack size from O(pixels) to O(height).
 */
export function createMagicWandSelection(
  imageData: ImageData,
  startX: number, startY: number,
  tolerance: number,
  feather: number,
): Uint8Array {
  const { data, width, height } = imageData;
  const mask = new Uint8Array(width * height);
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) return mask;

  const idx = (sy * width + sx) * 4;
  const tr = data[idx], tg = data[idx + 1], tb = data[idx + 2], ta = data[idx + 3];
  const tol4 = tolerance * 4;

  const matches = (pi: number): boolean => {
    const ci = pi * 4;
    return Math.abs(data[ci] - tr) + Math.abs(data[ci + 1] - tg) +
           Math.abs(data[ci + 2] - tb) + Math.abs(data[ci + 3] - ta) <= tol4;
  };

  // Stack entries: [xLeft, xRight, y, parentY]
  // parentY is the row we came from (-1 for seed) to avoid re-scanning the parent row
  const stack: number[] = [];

  // Find the initial span containing the seed
  let xl = sx;
  while (xl > 0 && matches((sy * width) + xl - 1)) xl--;
  let xr = sx;
  while (xr < width - 1 && matches((sy * width) + xr + 1)) xr++;

  // Fill the seed span
  for (let x = xl; x <= xr; x++) mask[sy * width + x] = 255;
  stack.push(xl, xr, sy, -1);

  while (stack.length > 0) {
    const parentY = stack.pop()!;
    const y = stack.pop()!;
    const spanR = stack.pop()!;
    const spanL = stack.pop()!;

    // Check rows above and below
    for (const ny of [y - 1, y + 1]) {
      if (ny < 0 || ny >= height || ny === parentY) continue;
      const rowOff = ny * width;
      let x = spanL;
      while (x <= spanR) {
        // Skip already-filled or non-matching pixels
        if (mask[rowOff + x] || !matches(rowOff + x)) { x++; continue; }
        // Found a matching pixel — expand left
        let nl = x;
        while (nl > 0 && !mask[rowOff + nl - 1] && matches(rowOff + nl - 1)) nl--;
        // Expand right
        let nr = x;
        while (nr < width - 1 && !mask[rowOff + nr + 1] && matches(rowOff + nr + 1)) nr++;
        // Fill span
        for (let fx = nl; fx <= nr; fx++) mask[rowOff + fx] = 255;
        stack.push(nl, nr, ny, y);
        // Skip past this span
        x = nr + 1;
      }
    }
  }

  if (feather > 0) return featherSelection(mask, width, height, feather);
  return mask;
}

/** Combine two selection masks. */
export function combineSelections(
  existing: Uint8Array,
  incoming: Uint8Array,
  mode: "replace" | "add" | "subtract" | "intersect",
): Uint8Array {
  if (mode === "replace") return incoming;
  const result = new Uint8Array(existing.length);
  for (let i = 0; i < existing.length; i++) {
    switch (mode) {
      case "add":
        result[i] = Math.min(255, existing[i] + incoming[i]);
        break;
      case "subtract":
        result[i] = Math.max(0, existing[i] - incoming[i]);
        break;
      case "intersect":
        result[i] = Math.min(existing[i], incoming[i]);
        break;
    }
  }
  return result;
}

/** Invert selection mask. */
export function invertSelection(mask: Uint8Array): Uint8Array {
  const result = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    result[i] = 255 - mask[i];
  }
  return result;
}

/** Apply feathering (box blur) to a selection mask.
 *  Uses a sliding-window accumulator for O(1) per pixel regardless of radius.
 */
export function featherSelection(
  mask: Uint8Array,
  width: number, height: number,
  radius: number,
): Uint8Array {
  if (radius <= 0) return mask;
  const r = Math.round(radius);

  // Horizontal pass
  const temp = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    // Seed the accumulator for x = 0
    let sum = 0;
    const rRight0 = Math.min(r, width - 1);
    for (let i = 0; i <= rRight0; i++) sum += mask[rowOff + i];
    temp[rowOff] = Math.round(sum / (rRight0 + 1));

    for (let x = 1; x < width; x++) {
      // Add the incoming pixel on the right
      const addIdx = x + r;
      if (addIdx < width) sum += mask[rowOff + addIdx];
      // Remove the outgoing pixel on the left
      const remIdx = x - r - 1;
      if (remIdx >= 0) sum -= mask[rowOff + remIdx];
      // Window count: min(x+r, width-1) - max(x-r, 0) + 1
      const count = Math.min(x + r, width - 1) - Math.max(x - r, 0) + 1;
      temp[rowOff + x] = Math.round(sum / count);
    }
  }

  // Vertical pass
  const result = new Uint8Array(mask.length);
  for (let x = 0; x < width; x++) {
    // Seed the accumulator for y = 0
    let sum = 0;
    const rBot0 = Math.min(r, height - 1);
    for (let i = 0; i <= rBot0; i++) sum += temp[i * width + x];
    result[x] = Math.round(sum / (rBot0 + 1));

    for (let y = 1; y < height; y++) {
      const addIdx = y + r;
      if (addIdx < height) sum += temp[addIdx * width + x];
      const remIdx = y - r - 1;
      if (remIdx >= 0) sum -= temp[remIdx * width + x];
      const count = Math.min(y + r, height - 1) - Math.max(y - r, 0) + 1;
      result[y * width + x] = Math.round(sum / count);
    }
  }

  return result;
}

/** Pre-computed edge runs for marching ants rendering.
 *  hRuns: [x0, x1, y][] — horizontal edge segments.
 *  vRuns: [y0, y1, x][] — vertical edge segments.
 */
export interface EdgeRuns {
  hRuns: number[][];
  vRuns: number[][];
}

/** Compute edge runs from a selection mask (called once per mask change). */
export function computeEdgeRuns(
  mask: Uint8Array,
  width: number, height: number,
): EdgeRuns {
  const hRuns: number[][] = [];

  for (let y = 0; y < height; y++) {
    // Top edges
    let rs = -1;
    for (let x = 0; x <= width; x++) {
      const sel = x < width && mask[y * width + x] >= 128;
      const edge = sel && (y === 0 || mask[(y - 1) * width + x] < 128);
      if (edge) { if (rs < 0) rs = x; }
      else { if (rs >= 0) { hRuns.push([rs, x, y]); rs = -1; } }
    }
    // Bottom edges
    rs = -1;
    for (let x = 0; x <= width; x++) {
      const sel = x < width && mask[y * width + x] >= 128;
      const edge = sel && (y === height - 1 || mask[(y + 1) * width + x] < 128);
      if (edge) { if (rs < 0) rs = x; }
      else { if (rs >= 0) { hRuns.push([rs, x, y + 1]); rs = -1; } }
    }
  }

  const vRuns: number[][] = [];

  for (let x = 0; x < width; x++) {
    // Left edges
    let rs = -1;
    for (let y = 0; y <= height; y++) {
      const sel = y < height && mask[y * width + x] >= 128;
      const edge = sel && (x === 0 || mask[y * width + (x - 1)] < 128);
      if (edge) { if (rs < 0) rs = y; }
      else { if (rs >= 0) { vRuns.push([rs, y, x]); rs = -1; } }
    }
    // Right edges
    rs = -1;
    for (let y = 0; y <= height; y++) {
      const sel = y < height && mask[y * width + x] >= 128;
      const edge = sel && (x === width - 1 || mask[y * width + (x + 1)] < 128);
      if (edge) { if (rs < 0) rs = y; }
      else { if (rs >= 0) { vRuns.push([rs, y, x + 1]); rs = -1; } }
    }
  }

  return { hRuns, vRuns };
}

/** Draw marching ants using pre-computed edge runs.
 *
 * Call computeEdgeRuns() once when the mask changes, then pass the result
 * here every frame — only line drawing + dash offset update happens per frame.
 */
export function drawMarchingAnts(
  ctx: CanvasRenderingContext2D,
  edgeRuns: EdgeRuns,
  zoom: number, panX: number, panY: number,
  dashOffset: number,
): void {
  const { hRuns, vRuns } = edgeRuns;

  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);

  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass === 0 ? "rgba(0,0,0,0.8)" : "rgba(255,255,255,0.8)";
    ctx.lineDashOffset = pass === 0 ? -dashOffset : -(dashOffset + 4);

    ctx.beginPath();
    for (const [x0, x1, y] of hRuns) {
      ctx.moveTo(panX + x0 * zoom, panY + y * zoom);
      ctx.lineTo(panX + x1 * zoom, panY + y * zoom);
    }
    for (const [y0, y1, x] of vRuns) {
      ctx.moveTo(panX + x * zoom, panY + y0 * zoom);
      ctx.lineTo(panX + x * zoom, panY + y1 * zoom);
    }
    ctx.stroke();
  }

  ctx.setLineDash([]);
  ctx.restore();
}
