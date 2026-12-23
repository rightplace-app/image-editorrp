import { useCallback, useEffect, useRef } from "react";
import { GripHorizontal } from "lucide-react";
import type { TextLayerData } from "../lib/layerStack.js";

interface TextOverlayProps {
  textData: TextLayerData;
  layerX: number;
  layerY: number;
  zoom: number;
  panX: number;
  panY: number;
  onChange: (text: string) => void;
  onMaxWidthChange: (w: number | null) => void;
  onPositionChange: (x: number, y: number) => void;
  onCommit: () => void;
  onCancel: () => void;
}

export function TextOverlay({
  textData,
  layerX,
  layerY,
  zoom,
  panX,
  panY,
  onChange,
  onMaxWidthChange,
  onPositionChange,
  onCommit,
  onCancel,
}: TextOverlayProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resizingRef = useRef(false);
  const resizeStartXRef = useRef(0);
  const resizeStartWidthRef = useRef(0);
  const movingRef = useRef(false);
  const moveStartRef = useRef({ clientX: 0, clientY: 0, layerX: 0, layerY: 0 });

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  // ── Resize handle (bottom-right) ──────────────────────────────
  const handleResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizingRef.current = true;
    resizeStartXRef.current = e.clientX;
    const boxEl = textareaRef.current?.parentElement;
    resizeStartWidthRef.current = boxEl
      ? boxEl.getBoundingClientRect().width / zoom
      : textData.maxWidth ?? 200;

    const onMove = (ev: MouseEvent) => {
      if (!resizingRef.current) return;
      const delta = (ev.clientX - resizeStartXRef.current) / zoom;
      const newWidth = Math.max(40, resizeStartWidthRef.current + delta);
      onMaxWidthChange(Math.round(newWidth));
    };
    const onUp = () => {
      resizingRef.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [zoom, textData.maxWidth, onMaxWidthChange]);

  // ── Move handle (top drag bar) ────────────────────────────────
  const handleMoveMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    movingRef.current = true;
    moveStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      layerX,
      layerY,
    };

    const onMove = (ev: MouseEvent) => {
      if (!movingRef.current) return;
      const dx = (ev.clientX - moveStartRef.current.clientX) / zoom;
      const dy = (ev.clientY - moveStartRef.current.clientY) / zoom;
      onPositionChange(
        Math.round(moveStartRef.current.layerX + dx),
        Math.round(moveStartRef.current.layerY + dy),
      );
    };
    const onUp = () => {
      movingRef.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [zoom, layerX, layerY, onPositionChange]);

  const MOVE_HANDLE_PX = 20; // h-5 = 1.25rem = 20px
  const left = panX + layerX * zoom;
  const top = panY + layerY * zoom - MOVE_HANDLE_PX;
  const scaledFontSize = textData.fontSize * zoom;
  const containerWidth = textData.maxWidth != null ? textData.maxWidth * zoom : undefined;

  return (
    <div
      className="comp-image-editor-text-overlay absolute pointer-events-auto"
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        left,
        top,
        zIndex: 50,
      }}
    >
      {/* Move handle — top bar */}
      <div
        onMouseDown={handleMoveMouseDown}
        className="comp-image-editor-text-overlay__move-handle flex items-center justify-center h-5 cursor-move bg-blue-500/80 rounded-t-sm select-none"
        title="Drag to move"
      >
        <GripHorizontal size={12} className="comp-image-editor-text-overlay__move-icon text-white/80" />
      </div>
      <div
        className="comp-image-editor-text-overlay__box relative border border-dashed border-blue-400 p-1"
        style={{
          minWidth: 40 * zoom,
          width: containerWidth,
        }}
      >
        <textarea
          ref={textareaRef}
          value={textData.text}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); onCancel(); }
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onCommit(); }
          }}
          className="comp-image-editor-text-overlay__textarea bg-transparent outline-none resize-none w-full min-w-[60px]"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          style={{
            fontFamily: textData.fontFamily,
            fontSize: scaledFontSize,
            fontWeight: textData.fontWeight,
            fontStyle: textData.fontStyle,
            color: textData.color,
            textAlign: textData.alignment,
            letterSpacing: textData.letterSpacing * zoom,
            lineHeight: textData.lineHeight,
            caretColor: textData.color,
          }}
          rows={textData.text.split("\n").length || 1}
        />
        {/* Resize handle — bottom-right corner */}
        <div
          onMouseDown={handleResizeMouseDown}
          className="comp-image-editor-text-overlay__resize-handle absolute -bottom-[3px] -right-[3px] w-[6px] h-[6px] bg-blue-500 cursor-ew-resize"
          title="Drag to set text width"
        />
      </div>
      <div className="comp-image-editor-text-overlay__actions flex gap-1 mt-1">
        <button
          onClick={onCancel}
          className="comp-image-editor-text-overlay__btn comp-image-editor-text-overlay__btn--cancel text-[10px] px-2 py-0.5 rounded border border-border bg-background hover:bg-foreground/10"
        >
          Cancel
        </button>
        <button
          onClick={onCommit}
          className="comp-image-editor-text-overlay__btn comp-image-editor-text-overlay__btn--commit text-[10px] px-2 py-0.5 rounded bg-primary text-primary-foreground hover:opacity-90"
        >
          Done
        </button>
      </div>
    </div>
  );
}
