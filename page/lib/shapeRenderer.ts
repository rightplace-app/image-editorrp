// ── Shape Renderer ──────────────────────────────────────────────────
// Pure drawing functions for shapes on a Canvas 2D context.

export interface ShapeStyle {
  fillColor: string | null;
  strokeColor: string | null;
  strokeWidth: number;
  opacity: number;
}

function applyStyle(ctx: CanvasRenderingContext2D, style: ShapeStyle) {
  ctx.globalAlpha = style.opacity;
  if (style.fillColor) {
    ctx.fillStyle = style.fillColor;
    ctx.fill();
  }
  if (style.strokeColor) {
    ctx.strokeStyle = style.strokeColor;
    ctx.lineWidth = style.strokeWidth;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function drawRectangle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cornerRadius: number,
  style: ShapeStyle,
) {
  ctx.beginPath();
  if (cornerRadius > 0) {
    ctx.roundRect(x, y, w, h, cornerRadius);
  } else {
    ctx.rect(x, y, w, h);
  }
  applyStyle(ctx, style);
}

export function drawEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  style: ShapeStyle,
) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
  applyStyle(ctx, style);
}

export function drawLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  thickness: number,
  opacity: number,
  cap: CanvasLineCap = "round",
) {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.lineCap = cap;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

export function drawPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rotation: number,
  style: ShapeStyle,
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = rotation + (2 * Math.PI * i) / sides - Math.PI / 2;
    const px = cx + radius * Math.cos(angle);
    const py = cy + radius * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  applyStyle(ctx, style);
}

export function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  points: number,
  innerRatio: number,
  rotation: number,
  style: ShapeStyle,
) {
  const innerRadius = outerRadius * innerRatio;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const angle = rotation + (Math.PI * i) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const px = cx + r * Math.cos(angle);
    const py = cy + r * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  applyStyle(ctx, style);
}

export interface BezierAnchor {
  x: number;
  y: number;
  handleIn?: { x: number; y: number };
  handleOut?: { x: number; y: number };
}

export function drawBezierPath(
  ctx: CanvasRenderingContext2D,
  anchors: BezierAnchor[],
  closed: boolean,
  style: ShapeStyle,
) {
  if (anchors.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(anchors[0].x, anchors[0].y);

  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    const cp1 = prev.handleOut ?? { x: prev.x, y: prev.y };
    const cp2 = curr.handleIn ?? { x: curr.x, y: curr.y };
    ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, curr.x, curr.y);
  }

  if (closed && anchors.length > 2) {
    const last = anchors[anchors.length - 1];
    const first = anchors[0];
    const cp1 = last.handleOut ?? { x: last.x, y: last.y };
    const cp2 = first.handleIn ?? { x: first.x, y: first.y };
    ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, first.x, first.y);
    ctx.closePath();
  }

  applyStyle(ctx, style);
}

export function drawGradient(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  type: "linear" | "radial",
  startColor: string,
  endColor: string,
  opacity: number,
  w: number,
  h: number,
) {
  let grad: CanvasGradient;
  if (type === "radial") {
    const radius = Math.hypot(x2 - x1, y2 - y1);
    grad = ctx.createRadialGradient(x1, y1, 0, x1, y1, radius);
  } else {
    grad = ctx.createLinearGradient(x1, y1, x2, y2);
  }
  grad.addColorStop(0, startColor);
  grad.addColorStop(1, endColor);

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
