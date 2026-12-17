// ── Annotation Rendering Functions ───────────────────────────────────
// Pure Canvas 2D drawing helpers for annotation tools.

/** Draw a straight arrow with triangular head at end. */
export function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number,
  x2: number, y2: number,
  color: string,
  thickness: number,
  headSize: number,
  opacity: number,
): void {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = thickness;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const angle = Math.atan2(y2 - y1, x2 - x1);

  // Shaft
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Arrow head
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headSize * Math.cos(angle - Math.PI / 6),
    y2 - headSize * Math.sin(angle - Math.PI / 6),
  );
  ctx.lineTo(
    x2 - headSize * Math.cos(angle + Math.PI / 6),
    y2 - headSize * Math.sin(angle + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Draw a curved arrow using quadratic bezier + arrow head tangent to curve end. */
export function drawCurvedArrow(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number }[],
  color: string,
  thickness: number,
  headSize: number,
  opacity: number,
): void {
  if (points.length < 2) return;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = thickness;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);

  if (points.length === 2) {
    ctx.lineTo(points[1].x, points[1].y);
  } else {
    // Use quadratic bezier through midpoints
    for (let i = 1; i < points.length - 1; i++) {
      const cpx = points[i].x;
      const cpy = points[i].y;
      const endX = (points[i].x + points[i + 1].x) / 2;
      const endY = (points[i].y + points[i + 1].y) / 2;
      ctx.quadraticCurveTo(cpx, cpy, endX, endY);
    }
    const last = points[points.length - 1];
    const prev = points[points.length - 2];
    ctx.quadraticCurveTo(prev.x, prev.y, last.x, last.y);
  }
  ctx.stroke();

  // Arrow head tangent to curve end
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  const angle = Math.atan2(last.y - prev.y, last.x - prev.x);
  ctx.beginPath();
  ctx.moveTo(last.x, last.y);
  ctx.lineTo(
    last.x - headSize * Math.cos(angle - Math.PI / 6),
    last.y - headSize * Math.sin(angle - Math.PI / 6),
  );
  ctx.lineTo(
    last.x - headSize * Math.cos(angle + Math.PI / 6),
    last.y - headSize * Math.sin(angle + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Draw a callout box with rounded rect + triangular tail pointing to (tailX, tailY).
 *  The box and tail are drawn as a single unified path so no seam appears between them. */
export function drawCalloutBox(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  tailX: number, tailY: number,
  text: string,
  style: {
    fillColor: string;
    borderColor: string;
    textColor: string;
    fontSize: number;
    cornerRadius: number;
    opacity: number;
  },
): void {
  ctx.save();
  ctx.globalAlpha = style.opacity;

  const { x, y, w, h } = rect;
  const r = Math.min(style.cornerRadius, w / 2, h / 2);
  const lineWidth = Math.max(1.5, Math.min(w, h) * 0.02);
  const tailBase = Math.max(10, Math.min(w, h) * 0.15);
  const halfBase = tailBase / 2;

  const bx = x + w / 2;
  const by = y + h / 2;

  // Only show tail if tip is outside the box
  const showTail = !(tailX >= x && tailX <= x + w && tailY >= y && tailY <= y + h);

  ctx.beginPath();

  if (showTail) {
    // Determine which edge the tail exits from
    const angle = Math.atan2(tailY - by, tailX - bx);
    const aspectAngle = Math.atan2(h, w);
    const absAngle = Math.abs(angle);

    let edge: "top" | "right" | "bottom" | "left";
    if (absAngle <= aspectAngle) edge = "right";
    else if (absAngle >= Math.PI - aspectAngle) edge = "left";
    else if (angle > 0) edge = "bottom";
    else edge = "top";

    // Tail base points on the edge (t1 comes first in clockwise winding)
    let t1x: number, t1y: number, t2x: number, t2y: number;
    switch (edge) {
      case "top": {
        const mid = Math.max(x + r + halfBase, Math.min(x + w - r - halfBase, tailX));
        t1x = mid - halfBase; t1y = y;
        t2x = mid + halfBase; t2y = y;
        break;
      }
      case "right": {
        const mid = Math.max(y + r + halfBase, Math.min(y + h - r - halfBase, tailY));
        t1x = x + w; t1y = mid - halfBase;
        t2x = x + w; t2y = mid + halfBase;
        break;
      }
      case "bottom": {
        const mid = Math.max(x + r + halfBase, Math.min(x + w - r - halfBase, tailX));
        t1x = mid + halfBase; t1y = y + h;
        t2x = mid - halfBase; t2y = y + h;
        break;
      }
      case "left": {
        const mid = Math.max(y + r + halfBase, Math.min(y + h - r - halfBase, tailY));
        t1x = x; t1y = mid + halfBase;
        t2x = x; t2y = mid - halfBase;
        break;
      }
    }

    // Build a single unified clockwise path with the tail integrated into its edge
    ctx.moveTo(x + r, y);

    if (edge === "top") { ctx.lineTo(t1x, t1y); ctx.lineTo(tailX, tailY); ctx.lineTo(t2x, t2y); }
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);

    if (edge === "right") { ctx.lineTo(t1x, t1y); ctx.lineTo(tailX, tailY); ctx.lineTo(t2x, t2y); }
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);

    if (edge === "bottom") { ctx.lineTo(t1x, t1y); ctx.lineTo(tailX, tailY); ctx.lineTo(t2x, t2y); }
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);

    if (edge === "left") { ctx.lineTo(t1x, t1y); ctx.lineTo(tailX, tailY); ctx.lineTo(t2x, t2y); }
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  } else {
    // No tail — just rounded rect
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  ctx.fillStyle = style.fillColor;
  ctx.fill();
  ctx.strokeStyle = style.borderColor;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = "round";
  ctx.stroke();

  // Text inside box
  if (text) {
    ctx.fillStyle = style.textColor;
    ctx.font = `${style.fontSize}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + w / 2, y + h / 2, w - 8);
  }

  ctx.restore();
}

/** Draw a semi-transparent filled rectangle highlight. */
export function drawHighlightRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number,
  w: number, h: number,
  color: string,
  opacity: number,
): void {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

/** Draw a semi-transparent filled ellipse highlight. */
export function drawHighlightEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  rx: number, ry: number,
  color: string,
  opacity: number,
): void {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Draw a filled circle with a number centered inside. */
export function drawNumberedMarker(
  ctx: CanvasRenderingContext2D,
  x: number, y: number,
  num: number,
  size: number,
  bgColor: string,
  textColor: string,
): void {
  ctx.save();
  const radius = size / 2;
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.font = `bold ${Math.round(size * 0.55)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(num), x, y);
  ctx.restore();
}

/** Draw text with a rounded background box. */
export function drawTextLabel(
  ctx: CanvasRenderingContext2D,
  x: number, y: number,
  text: string,
  fontSize: number,
  textColor: string,
  bgColor: string,
  padding: number,
): void {
  ctx.save();
  ctx.font = `${fontSize}px sans-serif`;
  ctx.textBaseline = "top";
  const metrics = ctx.measureText(text);
  const tw = metrics.width;
  const th = fontSize * 1.2;

  // Background
  const bx = x - padding;
  const by = y - padding;
  const bw = tw + padding * 2;
  const bh = th + padding * 2;
  const r = 4;

  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.moveTo(bx + r, by);
  ctx.lineTo(bx + bw - r, by);
  ctx.arcTo(bx + bw, by, bx + bw, by + r, r);
  ctx.lineTo(bx + bw, by + bh - r);
  ctx.arcTo(bx + bw, by + bh, bx + bw - r, by + bh, r);
  ctx.lineTo(bx + r, by + bh);
  ctx.arcTo(bx, by + bh, bx, by + bh - r, r);
  ctx.lineTo(bx, by + r);
  ctx.arcTo(bx, by, bx + r, by, r);
  ctx.closePath();
  ctx.fill();

  // Text
  ctx.fillStyle = textColor;
  ctx.fillText(text, x, y);
  ctx.restore();
}
