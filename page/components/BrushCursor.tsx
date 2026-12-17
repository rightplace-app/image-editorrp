import { useEffect, useRef } from "react";

interface BrushCursorProps {
  posRef: React.RefObject<{ x: number; y: number } | null>;
  size: number;
  visible: boolean;
}

export function BrushCursor({ posRef, size, visible }: BrushCursorProps) {
  const outerRef = useRef<SVGCircleElement>(null);
  const innerRef = useRef<SVGCircleElement>(null);
  const rafRef = useRef(0);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!visible || size <= 0) return;
    const tick = () => {
      const pos = posRef.current;
      const outer = outerRef.current;
      const inner = innerRef.current;
      const svg = svgRef.current;
      if (pos && outer && inner && svg) {
        svg.style.display = "";
        const r = String(size / 2);
        outer.setAttribute("cx", String(pos.x));
        outer.setAttribute("cy", String(pos.y));
        outer.setAttribute("r", r);
        inner.setAttribute("cx", String(pos.x));
        inner.setAttribute("cy", String(pos.y));
        inner.setAttribute("r", r);
      } else if (svg) {
        svg.style.display = "none";
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [visible, size, posRef]);

  if (!visible || size <= 0) return null;

  return (
    <svg
      ref={svgRef}
      className="comp-image-editor-brush-cursor absolute inset-0 pointer-events-none"
      style={{ overflow: "visible" }}
    >
      <circle
        ref={outerRef}
        className="comp-image-editor-brush-cursor__ring comp-image-editor-brush-cursor__ring--outer"
        fill="none"
        stroke="rgba(0,0,0,0.6)"
        strokeWidth={1.5}
      />
      <circle
        ref={innerRef}
        className="comp-image-editor-brush-cursor__ring comp-image-editor-brush-cursor__ring--inner"
        fill="none"
        stroke="rgba(255,255,255,0.8)"
        strokeWidth={0.75}
      />
    </svg>
  );
}
