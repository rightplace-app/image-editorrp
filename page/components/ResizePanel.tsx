import { useState } from "react";
import { Link, Unlink } from "lucide-react";
import { Button, Input } from "@rightplace/ui";

const PERCENT_OPTIONS = [25, 50, 75, 100, 150, 200] as const;

const PRESETS = [
  { label: "HD", w: 1280, h: 720 },
  { label: "Full HD", w: 1920, h: 1080 },
  { label: "2K", w: 2560, h: 1440 },
  { label: "4K", w: 3840, h: 2160 },
  { label: "Instagram Post", w: 1080, h: 1080 },
  { label: "Instagram Story", w: 1080, h: 1920 },
  { label: "Twitter/X Header", w: 1500, h: 500 },
  { label: "YouTube Thumb", w: 1280, h: 720 },
] as const;

interface ResizePanelProps {
  widthStr: string;
  heightStr: string;
  originalW: number;
  originalH: number;
  lockAspect: boolean;
  onWidthChange: (w: string) => void;
  onHeightChange: (h: string) => void;
  onLockToggle: () => void;
  onPercentChange: (pct: number) => void;
  onPreset: (w: number, h: number) => void;
  onApply: () => void;
  resizeValid: boolean;
}

export function ResizePanel({
  widthStr,
  heightStr,
  originalW,
  originalH,
  lockAspect,
  onWidthChange,
  onHeightChange,
  onLockToggle,
  onPercentChange,
  onPreset,
  onApply,
  resizeValid,
}: ResizePanelProps) {
  const [presetsOpen, setPresetsOpen] = useState(false);

  // Compute current percentage relative to original
  const curW = parseInt(widthStr, 10);
  const curPct = originalW > 0 && !isNaN(curW) ? Math.round((curW / originalW) * 100) : null;

  return (
    <div className="comp-image-editor-resize flex flex-col gap-3 p-3">
      {/* Pixel inputs */}
      <div className="comp-image-editor-resize__inputs flex flex-col gap-2">
        <label className="comp-image-editor-resize__field flex flex-col gap-1">
          <span className="comp-image-editor-resize__label text-sm">Width</span>
          <Input
            type="text"
            inputMode="numeric"
            value={widthStr}
            onChange={(e) => onWidthChange(e.target.value.replace(/[^\d]/g, ""))}
            className="comp-image-editor-resize__input w-full h-8 tabular-nums"
          />
        </label>
        <label className="comp-image-editor-resize__field flex flex-col gap-1">
          <span className="comp-image-editor-resize__label text-sm">Height</span>
          <Input
            type="text"
            inputMode="numeric"
            value={heightStr}
            onChange={(e) => onHeightChange(e.target.value.replace(/[^\d]/g, ""))}
            className="comp-image-editor-resize__input w-full h-8 tabular-nums"
          />
        </label>
        <button
          onClick={onLockToggle}
          className={`comp-image-editor-resize__lock ${lockAspect ? "comp-image-editor-resize__lock--locked" : ""} flex items-center gap-2 px-2 py-1 rounded-md text-sm hover:bg-foreground/[0.06]`}
        >
          {lockAspect ? <Link size={14} /> : <Unlink size={14} />}
          {lockAspect ? "Aspect ratio locked" : "Aspect ratio unlocked"}
        </button>
      </div>

      {/* Percentage quick-picks */}
      <div className="comp-image-editor-resize__scale flex flex-col gap-1">
        <span className="comp-image-editor-resize__label text-sm">Scale</span>
        <div className="comp-image-editor-resize__pct-grid grid grid-cols-3 gap-1">
          {PERCENT_OPTIONS.map((pct) => (
            <button
              key={pct}
              onClick={() => onPercentChange(pct)}
              className={`comp-image-editor-resize__pct ${curPct === pct ? "comp-image-editor-resize__pct--active" : ""} px-2 py-1 rounded text-sm tabular-nums ${
                curPct === pct
                  ? "bg-foreground/10 font-medium"
                  : "hover:bg-foreground/[0.04]"
              }`}
            >
              {pct}%
            </button>
          ))}
        </div>
        {curPct !== null && !PERCENT_OPTIONS.includes(curPct as typeof PERCENT_OPTIONS[number]) && (
          <div className="comp-image-editor-resize__pct-current text-[10px] tabular-nums opacity-50 px-1">
            Current: {curPct}%
          </div>
        )}
      </div>

      {/* Preset sizes */}
      <div className="comp-image-editor-resize__presets flex flex-col gap-1">
        <button
          onClick={() => setPresetsOpen(!presetsOpen)}
          className="comp-image-editor-resize__presets-toggle text-sm opacity-60 hover:opacity-100 text-left"
        >
          Presets {presetsOpen ? "▾" : "▸"}
        </button>
        {presetsOpen && (
          <div className="comp-image-editor-resize__presets-list flex flex-col gap-0.5">
            {PRESETS.map((p) => {
              const match =
                (curW === p.w && parseInt(heightStr, 10) === p.h) ||
                (curW === p.h && parseInt(heightStr, 10) === p.w);
              return (
                <button
                  key={p.label}
                  onClick={() => onPreset(p.w, p.h)}
                  className={`comp-image-editor-resize__preset ${match ? "comp-image-editor-resize__preset--active" : ""} flex items-center justify-between px-2 py-1 rounded text-sm text-left ${
                    match
                      ? "bg-foreground/10 font-medium"
                      : "hover:bg-foreground/[0.04]"
                  }`}
                >
                  <span className="comp-image-editor-resize__preset-label">{p.label}</span>
                  <span className="comp-image-editor-resize__preset-dims opacity-40 tabular-nums text-[10px]">
                    {p.w}×{p.h}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Original size reference */}
      {originalW > 0 && (
        <div className="comp-image-editor-resize__original text-[10px] tabular-nums opacity-40 px-1">
          Original: {originalW} × {originalH}
        </div>
      )}

      <Button size="sm" className="comp-image-editor-resize__btn" onClick={onApply} disabled={!resizeValid}>
        Apply
      </Button>
    </div>
  );
}
