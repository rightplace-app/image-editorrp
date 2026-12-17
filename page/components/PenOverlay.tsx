import { useEffect, useRef } from "react";
import type { BezierAnchor } from "../lib/shapeRenderer.js";

interface PenOverlayProps {
  anchors: BezierAnchor[];
  mousePosRef: React.RefObject<{ x: number; y: number } | null>;
  zoom: number;
  panX: number;
  panY: number;
  closed: boolean;
}

function toScreen(
  x: number,
  y: number,
  zoom: number,
  panX: number,
  panY: number,
): [number, number] {
  return [panX + x * zoom, panY + y * zoom];
}

export function PenOverlay({
  anchors,
  mousePosRef,
  zoom,
  panX,
  panY,
  closed,
}: PenOverlayProps) {
  const previewLineRef = useRef<SVGLineElement>(null);
  const rafRef = useRef(0);

  // Imperatively update preview line position via rAF
  useEffect(() => {
    if (closed || anchors.length === 0) return;
    const tick = () => {
      const line = previewLineRef.current;
      const pos = mousePosRef.current;
      if (line && pos && anchors.length > 0) {
        const last = anchors[anchors.length - 1];
        line.setAttribute("x1", String(panX + last.x * zoom));
        line.setAttribute("y1", String(panY + last.y * zoom));
        line.setAttribute("x2", String(panX + pos.x * zoom));
        line.setAttribute("y2", String(panY + pos.y * zoom));
        line.style.display = "";
      } else if (line) {
        line.style.display = "none";
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [closed, anchors, zoom, panX, panY, mousePosRef]);
  if (anchors.length === 0) return null;

  const elements: React.ReactNode[] = [];

  // Draw segments between anchors
  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    const cp1 = prev.handleOut ?? prev;
    const cp2 = curr.handleIn ?? curr;
    const [sx, sy] = toScreen(prev.x, prev.y, zoom, panX, panY);
    const [c1x, c1y] = toScreen(cp1.x, cp1.y, zoom, panX, panY);
    const [c2x, c2y] = toScreen(cp2.x, cp2.y, zoom, panX, panY);
    const [ex, ey] = toScreen(curr.x, curr.y, zoom, panX, panY);
    elements.push(
      <path
        key={`seg-${i}`}
        className="comp-image-editor-pen-overlay__segment"
        d={`M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey}`}
        fill="none"
        stroke="rgba(0, 150, 255, 0.8)"
        strokeWidth={1.5}
      />,
    );
  }

  // Closing segment
  if (closed && anchors.length > 2) {
    const last = anchors[anchors.length - 1];
    const first = anchors[0];
    const cp1 = last.handleOut ?? last;
    const cp2 = first.handleIn ?? first;
    const [sx, sy] = toScreen(last.x, last.y, zoom, panX, panY);
    const [c1x, c1y] = toScreen(cp1.x, cp1.y, zoom, panX, panY);
    const [c2x, c2y] = toScreen(cp2.x, cp2.y, zoom, panX, panY);
    const [ex, ey] = toScreen(first.x, first.y, zoom, panX, panY);
    elements.push(
      <path
        key="close"
        className="comp-image-editor-pen-overlay__segment comp-image-editor-pen-overlay__segment--close"
        d={`M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey}`}
        fill="none"
        stroke="rgba(0, 150, 255, 0.8)"
        strokeWidth={1.5}
      />,
    );
  }

  // Dashed preview line — imperatively updated via ref (no re-render on mouse move)

  // Anchor points and handles
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const [ax, ay] = toScreen(a.x, a.y, zoom, panX, panY);

    // Handle lines + circles
    if (a.handleIn) {
      const [hx, hy] = toScreen(a.handleIn.x, a.handleIn.y, zoom, panX, panY);
      elements.push(
        <line key={`hi-line-${i}`} className="comp-image-editor-pen-overlay__handle-line comp-image-editor-pen-overlay__handle-line--in" x1={ax} y1={ay} x2={hx} y2={hy} stroke="rgba(0,150,255,0.5)" strokeWidth={0.75} />,
        <circle key={`hi-${i}`} className="comp-image-editor-pen-overlay__handle comp-image-editor-pen-overlay__handle--in" cx={hx} cy={hy} r={3} fill="white" stroke="rgba(0,150,255,0.8)" strokeWidth={1} />,
      );
    }
    if (a.handleOut) {
      const [hx, hy] = toScreen(a.handleOut.x, a.handleOut.y, zoom, panX, panY);
      elements.push(
        <line key={`ho-line-${i}`} className="comp-image-editor-pen-overlay__handle-line comp-image-editor-pen-overlay__handle-line--out" x1={ax} y1={ay} x2={hx} y2={hy} stroke="rgba(0,150,255,0.5)" strokeWidth={0.75} />,
        <circle key={`ho-${i}`} className="comp-image-editor-pen-overlay__handle comp-image-editor-pen-overlay__handle--out" cx={hx} cy={hy} r={3} fill="white" stroke="rgba(0,150,255,0.8)" strokeWidth={1} />,
      );
    }

    // Anchor square
    const isFirst = i === 0;
    elements.push(
      <rect
        key={`anchor-${i}`}
        className={`comp-image-editor-pen-overlay__anchor ${isFirst ? "comp-image-editor-pen-overlay__anchor--first" : ""}`}
        x={ax - 3}
        y={ay - 3}
        width={6}
        height={6}
        fill={isFirst ? "rgba(0,150,255,0.8)" : "white"}
        stroke="rgba(0,150,255,0.8)"
        strokeWidth={1}
      />,
    );
  }

  return (
    <svg
      className="comp-image-editor-pen-overlay absolute inset-0 pointer-events-none"
      style={{ zIndex: 11, overflow: "visible" }}
    >
      {elements}
      {!closed && anchors.length > 0 && (
        <line
          ref={previewLineRef}
          className="comp-image-editor-pen-overlay__preview-line"
          stroke="rgba(0, 150, 255, 0.5)"
          strokeWidth={1}
          strokeDasharray="4 4"
          style={{ display: "none" }}
        />
      )}
    </svg>
  );
}
