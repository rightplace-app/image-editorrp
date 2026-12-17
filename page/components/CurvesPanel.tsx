import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@rightplace/ui";

// ── Cubic spline interpolation (Fritsch-Carlson monotone Hermite) ────

function buildCurveLUT(points: { x: number; y: number }[]): Uint8Array {
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const n = sorted.length;
  const lut = new Uint8Array(256);

  if (n < 2) {
    // Identity
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  // Monotone cubic Hermite interpolation (Fritsch-Carlson)
  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    dx.push(sorted[i + 1].x - sorted[i].x);
    dy.push(sorted[i + 1].y - sorted[i].y);
    m.push(dy[i] / dx[i]);
  }

  const tangents: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents.push(0);
    } else {
      tangents.push((m[i - 1] + m[i]) / 2);
    }
  }
  tangents.push(m[n - 2]);

  // Fritsch-Carlson modification for monotonicity
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-10) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const s = a * a + b * b;
      if (s > 9) {
        const tau = 3 / Math.sqrt(s);
        tangents[i] = tau * a * m[i];
        tangents[i + 1] = tau * b * m[i];
      }
    }
  }

  // Evaluate the spline at each integer 0-255
  for (let x = 0; x < 256; x++) {
    if (x <= sorted[0].x) {
      lut[x] = Math.max(0, Math.min(255, Math.round(sorted[0].y)));
    } else if (x >= sorted[n - 1].x) {
      lut[x] = Math.max(0, Math.min(255, Math.round(sorted[n - 1].y)));
    } else {
      // Find segment
      let seg = 0;
      for (let i = 0; i < n - 1; i++) {
        if (x >= sorted[i].x && x <= sorted[i + 1].x) { seg = i; break; }
      }
      const h = dx[seg];
      const t = (x - sorted[seg].x) / h;
      const t2 = t * t;
      const t3 = t2 * t;
      // Hermite basis
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      const val = h00 * sorted[seg].y + h10 * h * tangents[seg] + h01 * sorted[seg + 1].y + h11 * h * tangents[seg + 1];
      lut[x] = Math.max(0, Math.min(255, Math.round(val)));
    }
  }

  return lut;
}

// ── Draw curve helper ────────────────────────────────────────────────

function drawCurve(
  canvas: HTMLCanvasElement | null,
  points: { x: number; y: number }[],
  lut: Uint8Array,
  channel: "all" | "r" | "g" | "b",
) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d")!;
  const s = canvas.width;
  ctx.clearRect(0, 0, s, s);

  // Grid
  ctx.strokeStyle = "rgba(128,128,128,0.15)";
  ctx.lineWidth = 0.5;
  for (let i = 1; i < 4; i++) {
    const p = (i / 4) * s;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(s, p); ctx.stroke();
  }

  // Diagonal baseline
  ctx.strokeStyle = "rgba(128,128,128,0.3)";
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(0, s); ctx.lineTo(s, 0); ctx.stroke();
  ctx.setLineDash([]);

  // Curve from LUT
  const color = channel === "all" ? "rgba(255,255,255,0.8)"
    : channel === "r" ? "rgba(255,80,80,0.8)"
    : channel === "g" ? "rgba(80,200,80,0.8)" : "rgba(80,80,255,0.8)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * s;
    const y = s - (lut[i] / 255) * s;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Control points
  ctx.fillStyle = "white";
  ctx.strokeStyle = "rgba(0,0,0,0.5)";
  ctx.lineWidth = 1;
  for (const p of points) {
    const px = (p.x / 255) * s;
    const py = s - (p.y / 255) * s;
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

// ── CurvesPanel ──────────────────────────────────────────────────────

interface CurvesPanelProps {
  onPreview: (config: { lut: Uint8Array; channel: "all" | "r" | "g" | "b" } | null) => void;
  onApply: (lut: Uint8Array, channel: "all" | "r" | "g" | "b") => void;
  onCancel: () => void;
  isActive?: boolean;
}

export function CurvesPanel({ onPreview, onApply, onCancel, isActive = true }: CurvesPanelProps) {
  const [channel, setChannel] = useState<"all" | "r" | "g" | "b">("all");
  const [points, setPoints] = useState<{ x: number; y: number }[]>([
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef<number | null>(null);
  const CANVAS_SIZE = 180;

  // Build LUT and update preview whenever points change
  useEffect(() => {
    const lut = buildCurveLUT(points);
    drawCurve(canvasRef.current, points, lut, channel);
    if (!isActive) { onPreview(null); return; }
    const isIdentity = points.length === 2 && points[0].x === 0 && points[0].y === 0 && points[1].x === 255 && points[1].y === 255;
    onPreview(isIdentity ? null : { lut, channel });
  }, [points, channel, onPreview, isActive]);

  // Mouse handlers for the curve canvas
  const toCanvasCoords = useCallback((clientX: number, clientY: number) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = Math.round(((clientX - rect.left) / rect.width) * 255);
    const y = Math.round((1 - (clientY - rect.top) / rect.height) * 255);
    return { x: Math.max(0, Math.min(255, x)), y: Math.max(0, Math.min(255, y)) };
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    const { x, y } = toCanvasCoords(e.clientX, e.clientY);
    // Check if near an existing point (within 15 units in 0-255 space)
    const hitIdx = points.findIndex(p => Math.hypot(p.x - x, p.y - y) < 15);
    if (hitIdx >= 0) {
      draggingRef.current = hitIdx;
    } else if (points.length < 10) {
      // Add new point
      const newPoints = [...points, { x, y }].sort((a, b) => a.x - b.x);
      setPoints(newPoints);
      draggingRef.current = newPoints.findIndex(p => p.x === x && p.y === y);
    }
  }, [points, toCanvasCoords]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (draggingRef.current === null) return;
    const { x, y } = toCanvasCoords(e.clientX, e.clientY);
    const idx = draggingRef.current;
    setPoints(prev => {
      const newPoints = [...prev];
      if (idx === 0) {
        // First point: lock X to 0
        newPoints[idx] = { x: 0, y };
      } else if (idx === prev.length - 1) {
        // Last point: lock X to 255
        newPoints[idx] = { x: 255, y };
      } else {
        // Middle points: constrain X between neighbors
        const minX = newPoints[idx - 1].x + 1;
        const maxX = newPoints[idx + 1].x - 1;
        newPoints[idx] = { x: Math.max(minX, Math.min(maxX, x)), y };
      }
      return newPoints;
    });
  }, [toCanvasCoords]);

  const handleMouseUp = useCallback(() => {
    draggingRef.current = null;
  }, []);

  // Double-click to remove a point (except endpoints)
  const handleDoubleClick = useCallback((e: React.MouseEvent) => {
    const { x, y } = toCanvasCoords(e.clientX, e.clientY);
    const hitIdx = points.findIndex(p => Math.hypot(p.x - x, p.y - y) < 15);
    if (hitIdx > 0 && hitIdx < points.length - 1) {
      setPoints(points.filter((_, i) => i !== hitIdx));
    }
  }, [points, toCanvasCoords]);

  const handleReset = useCallback(() => {
    setPoints([{ x: 0, y: 0 }, { x: 255, y: 255 }]);
    onPreview(null);
  }, [onPreview]);

  const isIdentity = points.length === 2 && points[0].x === 0 && points[0].y === 0 && points[1].x === 255 && points[1].y === 255;

  return (
    <div className="comp-image-editor-curves flex flex-col gap-3 p-3">

      {/* Channel selector */}
      <div className="comp-image-editor-curves__channels flex gap-1">
        {(["all", "r", "g", "b"] as const).map((ch) => (
          <button key={ch} onClick={() => setChannel(ch)}
            className={`comp-image-editor-curves__channel comp-image-editor-curves__channel--${ch} ${channel === ch ? "comp-image-editor-curves__channel--active" : ""} flex-1 px-1 py-1 rounded text-sm text-center uppercase ${
              channel === ch ? "bg-foreground/10 font-medium" : "hover:bg-foreground/[0.04]"
            }`}
          >
            {ch === "all" ? "All" : ch.toUpperCase()}
          </button>
        ))}
      </div>

      {/* Curve canvas */}
      <canvas
        ref={canvasRef}
        width={CANVAS_SIZE}
        height={CANVAS_SIZE}
        className="comp-image-editor-curves__canvas w-full aspect-square rounded bg-foreground/5 cursor-crosshair"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
      />

      <p className="comp-image-editor-curves__hint text-[10px] opacity-50">Click to add points. Drag to adjust. Double-click to remove.</p>

      <div className="comp-image-editor-curves__actions flex gap-2">
        <Button variant="outline" size="sm" className="comp-image-editor-curves__btn comp-image-editor-curves__btn--cancel flex-1" onClick={() => { handleReset(); onCancel(); }}>Cancel</Button>
        <Button size="sm" className="comp-image-editor-curves__btn comp-image-editor-curves__btn--apply flex-1" onClick={() => { const lut = buildCurveLUT(points); onApply(lut, channel); handleReset(); }} disabled={isIdentity}>Apply</Button>
      </div>
    </div>
  );
}
