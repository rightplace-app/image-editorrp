import { useRef, useEffect, useCallback } from "react";

interface RulersOverlayProps {
  zoom: number;
  panX: number;
  panY: number;
  imageDims: { w: number; h: number };
  onAddGuide: (guide: { axis: "h" | "v"; position: number }) => void;
}

const RULER_SIZE = 20; // px

export function RulersOverlay({ zoom, panX, panY, imageDims, onAddGuide }: RulersOverlayProps) {
  const topRef = useRef<HTMLCanvasElement>(null);
  const leftRef = useRef<HTMLCanvasElement>(null);

  const drawRulers = useCallback(() => {
    drawHorizontalRuler(topRef.current, zoom, panX, imageDims.w);
    drawVerticalRuler(leftRef.current, zoom, panY, imageDims.h);
  }, [zoom, panX, panY, imageDims]);

  useEffect(() => {
    drawRulers();
  }, [drawRulers]);

  // Resize canvases to match parent
  useEffect(() => {
    const ro = new ResizeObserver(() => drawRulers());
    if (topRef.current?.parentElement) ro.observe(topRef.current.parentElement);
    return () => ro.disconnect();
  }, [drawRulers]);

  return (
    <>
      {/* Corner square */}
      <div
        className="comp-image-editor-rulers__corner absolute top-0 left-0 bg-background border-r border-b border-border/30 z-10"
        style={{ width: RULER_SIZE, height: RULER_SIZE }}
      />
      {/* Top ruler */}
      <canvas
        ref={topRef}
        className="comp-image-editor-rulers comp-image-editor-rulers--horizontal absolute top-0 bg-background/90 border-b border-border/30 z-10 cursor-col-resize"
        style={{ left: RULER_SIZE, right: 0, height: RULER_SIZE }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const imgPos = (mx - (panX - RULER_SIZE)) / zoom;
          if (imgPos >= 0 && imgPos <= imageDims.w) {
            onAddGuide({ axis: "v", position: Math.round(imgPos) });
          }
        }}
      />
      {/* Left ruler */}
      <canvas
        ref={leftRef}
        className="comp-image-editor-rulers comp-image-editor-rulers--vertical absolute left-0 bg-background/90 border-r border-border/30 z-10 cursor-row-resize"
        style={{ top: RULER_SIZE, bottom: 0, width: RULER_SIZE }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const my = e.clientY - rect.top;
          const imgPos = (my - (panY - RULER_SIZE)) / zoom;
          if (imgPos >= 0 && imgPos <= imageDims.h) {
            onAddGuide({ axis: "h", position: Math.round(imgPos) });
          }
        }}
      />
    </>
  );
}

function drawHorizontalRuler(canvas: HTMLCanvasElement | null, zoom: number, panX: number, imgW: number) {
  if (!canvas) return;
  const parent = canvas.parentElement;
  if (!parent) return;
  const w = parent.clientWidth - RULER_SIZE;
  const h = RULER_SIZE;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;

  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  // Determine tick interval based on zoom
  const baseInterval = zoom > 4 ? 10 : zoom > 1 ? 50 : zoom > 0.5 ? 100 : 200;
  const majorInterval = baseInterval * 5;

  ctx.fillStyle = "rgba(128,128,128,0.5)";
  ctx.font = "9px system-ui";
  ctx.textAlign = "center";

  // panX is the image's left position in the container. Ruler offset = RULER_SIZE.
  const offset = panX - RULER_SIZE;

  for (let px = 0; px <= imgW; px += baseInterval) {
    const sx = offset + px * zoom;
    if (sx < -10 || sx > w + 10) continue;

    const isMajor = px % majorInterval === 0;
    ctx.strokeStyle = "rgba(128,128,128,0.4)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(sx, isMajor ? 0 : h * 0.5);
    ctx.lineTo(sx, h);
    ctx.stroke();

    if (isMajor) {
      ctx.fillText(String(px), sx, 9);
    }
  }
}

function drawVerticalRuler(canvas: HTMLCanvasElement | null, zoom: number, panY: number, imgH: number) {
  if (!canvas) return;
  const parent = canvas.parentElement;
  if (!parent) return;
  const w = RULER_SIZE;
  const h = parent.clientHeight - RULER_SIZE;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;

  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const baseInterval = zoom > 4 ? 10 : zoom > 1 ? 50 : zoom > 0.5 ? 100 : 200;
  const majorInterval = baseInterval * 5;

  ctx.fillStyle = "rgba(128,128,128,0.5)";
  ctx.font = "9px system-ui";
  ctx.textAlign = "right";

  const offset = panY - RULER_SIZE;

  for (let py = 0; py <= imgH; py += baseInterval) {
    const sy = offset + py * zoom;
    if (sy < -10 || sy > h + 10) continue;

    const isMajor = py % majorInterval === 0;
    ctx.strokeStyle = "rgba(128,128,128,0.4)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(isMajor ? 0 : w * 0.5, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();

    if (isMajor) {
      ctx.save();
      ctx.translate(9, sy);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = "center";
      ctx.fillText(String(py), 0, 0);
      ctx.restore();
    }
  }
}
