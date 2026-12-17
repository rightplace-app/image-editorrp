import { useState } from "react";
import { Button } from "@rightplace/ui";
import { ArrowRightLeft } from "lucide-react";
import type { CropRect } from "../hooks/useImageEditor.js";

const SOCIAL_PRESETS = [
  { label: "Instagram Post", w: 1080, h: 1080, aspect: 1 },
  { label: "Instagram Story", w: 1080, h: 1920, aspect: 9 / 16 },
  { label: "Twitter/X Header", w: 1500, h: 500, aspect: 3 },
  { label: "Facebook Cover", w: 1200, h: 630, aspect: 1200 / 630 },
  { label: "YouTube Thumb", w: 1280, h: 720, aspect: 16 / 9 },
  { label: "LinkedIn Banner", w: 1584, h: 396, aspect: 4 },
] as const;

/** Check if two aspect values match (within floating-point tolerance). */
function aspectMatch(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) < 0.001;
}

/** Check if the current aspect matches a preset (in either orientation). */
function isSelected(cropAspect: number | null, value: number | null): boolean {
  if (aspectMatch(cropAspect, value)) return true;
  if (value !== null && value !== 1 && cropAspect !== null) {
    return aspectMatch(cropAspect, 1 / value);
  }
  return false;
}

const RATIOS = [
  { label: "Free", value: null },
  { label: "1:1", value: 1 },
  { label: "4:3", value: 4 / 3 },
  { label: "3:2", value: 3 / 2 },
  { label: "16:9", value: 16 / 9 },
] as const;

interface CropPanelProps {
  cropRect: CropRect | null;
  cropAspect: number | null;
  onAspectChange: (aspect: number | null) => void;
  onApply: () => void;
  onCancel: () => void;
  cropValid: boolean;
}

export function CropPanel({
  cropRect,
  cropAspect,
  onAspectChange,
  onApply,
  onCancel,
  cropValid,
}: CropPanelProps) {
  const [socialOpen, setSocialOpen] = useState(false);

  const canSwap = cropAspect !== null && cropAspect !== 1;

  return (
    <div className="comp-image-editor-crop flex flex-col gap-3 p-3">
      <div className="comp-image-editor-crop__group flex flex-col gap-1">
        <div className="comp-image-editor-crop__row flex items-center justify-between">
          <span className="comp-image-editor-crop__label text-sm">Aspect Ratio</span>
          {canSwap && (
            <button
              className="comp-image-editor-crop__swap p-1 rounded hover:bg-foreground/[0.08] text-foreground/60 hover:text-foreground"
              title="Swap orientation"
              onClick={() => onAspectChange(1 / cropAspect)}
            >
              <ArrowRightLeft size={14} />
            </button>
          )}
        </div>
        {RATIOS.map((opt) => (
          <button
            key={opt.label}
            onClick={() => {
              // If already selected in either orientation, toggle orientation
              if (isSelected(cropAspect, opt.value) && opt.value !== null && opt.value !== 1) {
                onAspectChange(1 / cropAspect!);
              } else {
                onAspectChange(opt.value);
              }
            }}
            className={`comp-image-editor-crop__preset ${isSelected(cropAspect, opt.value) ? "comp-image-editor-crop__preset--active" : ""} px-2 py-1 rounded text-sm text-left ${
              isSelected(cropAspect, opt.value)
                ? "bg-foreground/10 font-medium"
                : "hover:bg-foreground/[0.04]"
            }`}
          >
            {opt.label}
            {/* Show current orientation indicator for non-square ratios */}
            {isSelected(cropAspect, opt.value) && opt.value !== null && opt.value !== 1 && cropAspect !== null && (
              <span className="comp-image-editor-crop__orient ml-1.5 opacity-40 text-[10px]">
                {cropAspect >= 1 ? "▭" : "▯"}
              </span>
            )}
          </button>
        ))}
        <div className="comp-image-editor-crop__social flex flex-col gap-1 mt-2">
          <button
            onClick={() => setSocialOpen(!socialOpen)}
            className="comp-image-editor-crop__social-toggle text-sm opacity-60 hover:opacity-100 text-left"
          >
            Social Media {socialOpen ? "▾" : "▸"}
          </button>
          {socialOpen && (
            <div className="comp-image-editor-crop__social-list flex flex-col gap-0.5">
              {SOCIAL_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  onClick={() => {
                    if (isSelected(cropAspect, preset.aspect) && preset.aspect !== 1) {
                      onAspectChange(1 / cropAspect!);
                    } else {
                      onAspectChange(preset.aspect);
                    }
                  }}
                  className={`comp-image-editor-crop__preset comp-image-editor-crop__preset--social ${isSelected(cropAspect, preset.aspect) ? "comp-image-editor-crop__preset--active" : ""} flex items-center justify-between px-2 py-1 rounded text-sm text-left ${
                    isSelected(cropAspect, preset.aspect)
                      ? "bg-foreground/10 font-medium"
                      : "hover:bg-foreground/[0.04]"
                  }`}
                >
                  <span className="comp-image-editor-crop__preset-label">{preset.label}</span>
                  <span className="comp-image-editor-crop__preset-dims opacity-40 tabular-nums text-[10px]">
                    {cropAspect !== null && isSelected(cropAspect, preset.aspect) && cropAspect < 1 && preset.aspect > 1
                      ? `${preset.h}×${preset.w}`
                      : `${preset.w}×${preset.h}`
                    }
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {cropRect && cropRect.w > 0 && cropRect.h > 0 && (
        <div className="comp-image-editor-crop__dims text-sm tabular-nums opacity-60">
          {Math.round(cropRect.w)} × {Math.round(cropRect.h)}
        </div>
      )}
      <div className="comp-image-editor-crop__buttons flex gap-2">
        <Button
          variant="outline"
          size="sm"
          className="comp-image-editor-crop__btn comp-image-editor-crop__btn--cancel flex-1"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          size="sm"
          className="comp-image-editor-crop__btn comp-image-editor-crop__btn--apply flex-1"
          onClick={onApply}
          disabled={!cropValid}
        >
          Apply
        </Button>
      </div>
    </div>
  );
}
