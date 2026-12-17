// ── Scanline Flood Fill ────────────────────────────────────────────
// Stack-based scanline flood fill on raw ImageData.

export function hexToRGBA(hex: string): [number, number, number, number] {
  const h = hex.replace("#", "");
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  const a = h.length >= 8 ? parseInt(h.substring(6, 8), 16) : 255;
  return [r, g, b, a];
}

function colorDistance(
  data: Uint8ClampedArray,
  idx: number,
  tr: number,
  tg: number,
  tb: number,
  ta: number,
): number {
  const dr = data[idx] - tr;
  const dg = data[idx + 1] - tg;
  const db = data[idx + 2] - tb;
  const da = data[idx + 3] - ta;
  return Math.sqrt(dr * dr + dg * dg + db * db + da * da);
}

export function floodFill(
  imageData: ImageData,
  startX: number,
  startY: number,
  fillColor: [number, number, number, number],
  tolerance: number,
): void {
  const { width, height, data } = imageData;
  const visited = new Uint8Array(width * height);

  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return;

  const startIdx = (sy * width + sx) * 4;
  const tr = data[startIdx];
  const tg = data[startIdx + 1];
  const tb = data[startIdx + 2];
  const ta = data[startIdx + 3];

  // Don't fill if the target color is the same as fill color
  if (
    tr === fillColor[0] &&
    tg === fillColor[1] &&
    tb === fillColor[2] &&
    ta === fillColor[3]
  ) return;

  const [fr, fg, fb, fa] = fillColor;
  const stack: [number, number][] = [[sx, sy]];

  while (stack.length > 0) {
    const [x, y] = stack.pop()!;
    const vi = y * width + x;
    if (visited[vi]) continue;

    const idx = vi * 4;
    if (colorDistance(data, idx, tr, tg, tb, ta) > tolerance) continue;

    // Scan left
    let left = x;
    while (left > 0) {
      const li = y * width + (left - 1);
      if (visited[li] || colorDistance(data, li * 4, tr, tg, tb, ta) > tolerance) break;
      left--;
    }

    // Scan right
    let right = x;
    while (right < width - 1) {
      const ri = y * width + (right + 1);
      if (visited[ri] || colorDistance(data, ri * 4, tr, tg, tb, ta) > tolerance) break;
      right++;
    }

    // Fill the span
    for (let cx = left; cx <= right; cx++) {
      const ci = y * width + cx;
      visited[ci] = 1;
      const pi = ci * 4;
      data[pi] = fr;
      data[pi + 1] = fg;
      data[pi + 2] = fb;
      data[pi + 3] = fa;
    }

    // Push spans above and below
    for (let cx = left; cx <= right; cx++) {
      if (y > 0 && !visited[(y - 1) * width + cx]) {
        stack.push([cx, y - 1]);
      }
      if (y < height - 1 && !visited[(y + 1) * width + cx]) {
        stack.push([cx, y + 1]);
      }
    }
  }
}
