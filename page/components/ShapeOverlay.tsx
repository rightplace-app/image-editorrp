import { useEffect, useRef } from "react";

interface ShapeOverlayProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export function ShapeOverlay({ containerRef, canvasRef }: ShapeOverlayProps) {
  const overlayRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const overlay = overlayRef.current;
    if (!container || !overlay) return;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      overlay.width = Math.round(container.clientWidth * dpr);
      overlay.height = Math.round(container.clientHeight * dpr);
      overlay.style.width = `${container.clientWidth}px`;
      overlay.style.height = `${container.clientHeight}px`;
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [containerRef]);

  // Expose the canvas element via the provided ref
  useEffect(() => {
    if (canvasRef && "current" in canvasRef) {
      (canvasRef as React.MutableRefObject<HTMLCanvasElement | null>).current = overlayRef.current;
    }
  }, [canvasRef]);

  return (
    <canvas
      ref={overlayRef}
      className="comp-image-editor-shape-overlay absolute inset-0 pointer-events-none"
      style={{ zIndex: 10 }}
    />
  );
}
