// ── Text Rendering Engine ────────────────────────────────────────────
// Renders TextLayerData to a canvas using Canvas 2D API.

import type { TextLayerData } from "./layerStack";

/** Render text onto a canvas, clearing it first. */
export function renderTextToCanvas(
  canvas: HTMLCanvasElement,
  textData: TextLayerData,
  canvasWidth: number,
  canvasHeight: number,
): void {
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);

  const { text, fontFamily, fontSize, fontWeight, fontStyle, color,
    strokeColor, strokeWidth, shadowOffsetX, shadowOffsetY, shadowBlur, shadowColor,
    alignment, letterSpacing, lineHeight, maxWidth } = textData;

  if (!text) return;

  ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
  ctx.textAlign = alignment;
  ctx.textBaseline = "top";

  // Shadow
  if (shadowBlur > 0 || shadowOffsetX !== 0 || shadowOffsetY !== 0) {
    ctx.shadowOffsetX = shadowOffsetX;
    ctx.shadowOffsetY = shadowOffsetY;
    ctx.shadowBlur = shadowBlur;
    ctx.shadowColor = shadowColor;
  }

  // Split text into lines (respecting manual line breaks)
  const rawLines = text.split("\n");
  const lines: string[] = [];

  for (const rawLine of rawLines) {
    if (maxWidth && maxWidth > 0) {
      // Word-wrap
      const words = rawLine.split(" ");
      let currentLine = "";
      for (const word of words) {
        const testLine = currentLine ? `${currentLine} ${word}` : word;
        const w = measureLineWidth(ctx, testLine, letterSpacing);
        if (w > maxWidth && currentLine) {
          lines.push(currentLine);
          currentLine = word;
        } else {
          currentLine = testLine;
        }
      }
      if (currentLine) lines.push(currentLine);
      if (rawLine === "") lines.push("");
    } else {
      lines.push(rawLine);
    }
  }

  const lh = fontSize * lineHeight;

  // Text position offset (defaults to 0 for backwards compat)
  const ox = textData.x ?? 0;
  const oy = textData.y ?? 0;

  // Determine x position based on alignment
  let baseX: number;
  if (alignment === "center") baseX = ox + (maxWidth != null ? maxWidth / 2 : 0);
  else if (alignment === "right") baseX = ox + (maxWidth != null ? maxWidth : 0);
  else baseX = ox + 4;

  for (let i = 0; i < lines.length; i++) {
    const y = oy + 4 + i * lh;
    if (y > canvasHeight) break;

    if (letterSpacing !== 0) {
      drawTextWithSpacing(ctx, lines[i], baseX, y, letterSpacing, alignment, color, strokeColor, strokeWidth);
    } else {
      if (strokeColor && strokeWidth > 0) {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = strokeWidth;
        ctx.lineJoin = "round";
        ctx.strokeText(lines[i], baseX, y);
      }
      ctx.fillStyle = color;
      ctx.fillText(lines[i], baseX, y);
    }
  }
}

/** Measure text bounds for initial layer sizing. */
export function measureTextBounds(
  ctx: CanvasRenderingContext2D,
  textData: TextLayerData,
): { width: number; height: number } {
  const { text, fontFamily, fontSize, fontWeight, fontStyle, letterSpacing, lineHeight, maxWidth } = textData;
  if (!text) return { width: 0, height: 0 };

  ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;

  const rawLines = text.split("\n");
  const lines: string[] = [];

  for (const rawLine of rawLines) {
    if (maxWidth && maxWidth > 0) {
      const words = rawLine.split(" ");
      let currentLine = "";
      for (const word of words) {
        const testLine = currentLine ? `${currentLine} ${word}` : word;
        const w = measureLineWidth(ctx, testLine, letterSpacing);
        if (w > maxWidth && currentLine) {
          lines.push(currentLine);
          currentLine = word;
        } else {
          currentLine = testLine;
        }
      }
      if (currentLine) lines.push(currentLine);
      if (rawLine === "") lines.push("");
    } else {
      lines.push(rawLine);
    }
  }

  let maxLineW = 0;
  for (const line of lines) {
    const w = measureLineWidth(ctx, line, letterSpacing);
    if (w > maxLineW) maxLineW = w;
  }

  const lh = fontSize * lineHeight;
  const totalH = lines.length * lh;

  return { width: Math.ceil(maxLineW) + 8, height: Math.ceil(totalH) + 8 };
}

// ── Helpers ──────────────────────────────────────────────────────────

function measureLineWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  letterSpacing: number,
): number {
  if (letterSpacing === 0) return ctx.measureText(text).width;
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    w += ctx.measureText(text[i]).width + (i < text.length - 1 ? letterSpacing : 0);
  }
  return w;
}

function drawTextWithSpacing(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number, y: number,
  spacing: number,
  alignment: "left" | "center" | "right",
  fillColor: string,
  strokeColor: string | null,
  strokeWidth: number,
): void {
  // Calculate total width for alignment offset
  let totalWidth = 0;
  for (let i = 0; i < text.length; i++) {
    totalWidth += ctx.measureText(text[i]).width + (i < text.length - 1 ? spacing : 0);
  }

  let startX = x;
  if (alignment === "center") startX = x - totalWidth / 2;
  else if (alignment === "right") startX = x - totalWidth;

  const savedAlign = ctx.textAlign;
  ctx.textAlign = "left";

  let cx = startX;
  for (let i = 0; i < text.length; i++) {
    if (strokeColor && strokeWidth > 0) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeWidth;
      ctx.lineJoin = "round";
      ctx.strokeText(text[i], cx, y);
    }
    ctx.fillStyle = fillColor;
    ctx.fillText(text[i], cx, y);
    cx += ctx.measureText(text[i]).width + spacing;
  }

  ctx.textAlign = savedAlign;
}
