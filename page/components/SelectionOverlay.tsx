import { useEffect, useMemo, useRef } from "react";
import { computeEdgeRuns, drawMarchingAnts } from "../lib/selectionEngine.js";

interface SelectionOverlayProps {
  mask: Uint8Array;
  maskWidth: number;
  maskHeight: number;
  zoom: number;
  panX: number;
  panY: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

export function SelectionOverlay({
  mask,
  maskWidth,
  maskHeight,
  zoom,
  panX,
  panY,
  containerRef,
}: SelectionOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dashOffsetRef = useRef(0);
  const rafRef = useRef(0);

  // Store volatile props in refs so the rAF loop reads latest values
  // without restarting the effect (which would reset dashOffset).
  const zoomRef = useRef(zoom);
  const panXRef = useRef(panX);
  const panYRef = useRef(panY);
  zoomRef.current = zoom;
  panXRef.current = panX;
  panYRef.current = panY;

  // Track canvas size separately — only resize when container actually changes
  const sizeRef = useRef({ w: 0, h: 0 });

  // Compute edge runs once when the mask changes (not every frame)
  const edgeRuns = useMemo(
    () => computeEdgeRuns(mask, maskWidth, maskHeight),
    [mask, maskWidth, maskHeight],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const animate = () => {
      const dpr = window.devicePixelRatio || 1;
      const cw = container.clientWidth;
      const ch = container.clientHeight;

      // Only resize canvas when dimensions actually change
      if (sizeRef.current.w !== cw || sizeRef.current.h !== ch) {
        sizeRef.current = { w: cw, h: ch };
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
        canvas.style.width = `${cw}px`;
        canvas.style.height = `${ch}px`;
      }

      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      drawMarchingAnts(ctx, edgeRuns, zoomRef.current, panXRef.current, panYRef.current, dashOffsetRef.current);
      dashOffsetRef.current += 0.5;

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafRef.current);
  }, [edgeRuns, containerRef]);

  return (
    <canvas
      ref={canvasRef}
      className="comp-image-editor-selection-overlay absolute inset-0 pointer-events-none"
      style={{ zIndex: 10 }}
    />
  );
}
