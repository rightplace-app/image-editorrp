import { useState } from "react";
import { Check, X, Plus, ChevronDown } from "lucide-react";
import { DEFAULT_ADJUSTMENTS, type Adjustments } from "../hooks/useImageEditor.js";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { useAppletUiState } from "@rightplace/applet-sdk/v2";

// ── Filter Presets ──────────────────────────────────────────────────

export const FILTER_PRESETS: readonly {
  name: string;
  adjustments: Partial<Adjustments>;
}[] = [
  { name: "Warm", adjustments: { temperature: 30, saturate: 15, brightness: 5 } },
  { name: "Cool", adjustments: { temperature: -25, saturate: -10, brightness: -5 } },
  { name: "Vintage", adjustments: { sepia: 40, contrast: -15, brightness: 10, saturate: -30, fade: 20 } },
  { name: "Noir", adjustments: { saturate: -100, contrast: 40, brightness: -10, grain: 15 } },
  { name: "Vivid", adjustments: { saturate: 50, contrast: 20, vibrance: 40 } },
  { name: "Matte", adjustments: { fade: 35, contrast: -10, saturate: -15 } },
  { name: "High Contrast", adjustments: { contrast: 50, saturate: 20, shadows: -20, highlights: 20 } },
  { name: "Film", adjustments: { grain: 25, fade: 15, temperature: 10, saturate: -20, vignette: 20 } },
];

// ── Custom Preset storage ─────────────────────────────────────────────

interface CustomPreset {
  name: string;
  adjustments: Partial<Adjustments>;
}

const CUSTOM_PRESETS_KEY = "image-editor:custom-presets";

// ── Preset Section ────────────────────────────────────────────────────

export function PresetSection({
  ctx,
  adjustments,
  onPresetClick,
}: {
  ctx: AppletCtx;
  adjustments: Adjustments;
  onPresetClick: (preset: { name: string; adjustments: Partial<Adjustments> }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [customPresets, setCustomPresets] = useAppletUiState<CustomPreset[]>(ctx, CUSTOM_PRESETS_KEY, []);
  const [showNameInput, setShowNameInput] = useState(false);
  const [newName, setNewName] = useState("");

  const isPresetActive = (preset: { adjustments: Partial<Adjustments> }) => {
    const merged = { ...DEFAULT_ADJUSTMENTS, ...preset.adjustments };
    return Object.keys(merged).every(
      (k) => merged[k as keyof Adjustments] === adjustments[k as keyof Adjustments],
    );
  };

  const matchesPreset = FILTER_PRESETS.some(isPresetActive) || customPresets.some(isPresetActive);

  const hasNonDefault = Object.keys(adjustments).some(
    (k) => adjustments[k as keyof Adjustments] !== DEFAULT_ADJUSTMENTS[k as keyof Adjustments],
  );

  const handleSavePreset = () => {
    const name = newName.trim();
    if (!name) return;
    const partial: Partial<Adjustments> = {};
    for (const k of Object.keys(adjustments) as (keyof Adjustments)[]) {
      if (adjustments[k] !== DEFAULT_ADJUSTMENTS[k]) {
        partial[k] = adjustments[k];
      }
    }
    const next = [...customPresets, { name, adjustments: partial }];
    setCustomPresets(next);
    setShowNameInput(false);
    setNewName("");
  };

  const handleDeletePreset = (idx: number) => {
    const next = customPresets.filter((_, i) => i !== idx);
    setCustomPresets(next);
  };

  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        className="comp-image-editor-preset-section__header w-full flex items-center justify-between px-4 py-2 hover:bg-foreground/[0.04]"
      >
        <span className="comp-image-editor-preset-section__title text-sm font-medium flex items-center gap-2">
          Presets
          {matchesPreset && (
            <span className="comp-image-editor-preset-section__indicator w-1.5 h-1.5 rounded-full bg-primary" />
          )}
        </span>
        <ChevronDown
          size={12}
          className={`comp-image-editor-preset-section__chevron ${open ? "" : "-rotate-90"}`}
        />
      </button>
      {open && (
        <div className="comp-image-editor-preset-section__body px-4 pb-3 flex flex-col gap-2">
          <div className="comp-image-editor-preset-section__grid grid grid-cols-2 gap-1.5">
            {FILTER_PRESETS.map((preset) => (
              <button
                key={preset.name}
                onClick={() => onPresetClick(preset)}
                className={`comp-image-editor-preset-section__preset ${isPresetActive(preset) ? "comp-image-editor-preset-section__preset--active" : ""} px-2 py-1.5 rounded-md text-sm tracking-tight text-left border ${
                  isPresetActive(preset)
                    ? "bg-foreground/10 border-primary"
                    : "hover:bg-foreground/[0.06] border-border"
                }`}
              >
                {preset.name}
              </button>
            ))}
          </div>

          {/* Custom presets */}
          {customPresets.length > 0 && (
            <>
              <span className="comp-image-editor-preset-section__custom-label text-[10px] opacity-50 mt-1">Custom</span>
              <div className="comp-image-editor-preset-section__grid comp-image-editor-preset-section__grid--custom grid grid-cols-2 gap-1.5">
                {customPresets.map((preset, idx) => (
                  <button
                    key={idx}
                    onClick={() => onPresetClick(preset)}
                    className={`comp-image-editor-preset-section__preset comp-image-editor-preset-section__preset--custom ${isPresetActive(preset) ? "comp-image-editor-preset-section__preset--active" : ""} group relative px-2 py-1.5 rounded-md text-sm tracking-tight text-left border ${
                      isPresetActive(preset)
                        ? "bg-foreground/10 border-primary"
                        : "hover:bg-foreground/[0.06] border-border"
                    }`}
                  >
                    {preset.name}
                    <span
                      onClick={(e) => { e.stopPropagation(); handleDeletePreset(idx); }}
                      className="comp-image-editor-preset-section__delete absolute -top-1 -right-1 hidden group-hover:flex size-3.5 items-center justify-center rounded-full bg-destructive text-destructive-foreground text-[9px] leading-none cursor-pointer"
                    >
                      ×
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          {/* Save preset */}
          {showNameInput ? (
            <div className="comp-image-editor-preset-section__save-row flex items-center gap-1 mt-1">
              <input
                type="text"
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleSavePreset(); if (e.key === "Escape") setShowNameInput(false); }}
                placeholder="Preset name"
                className="comp-image-editor-preset-section__name-input flex-1 h-6 px-2 rounded bg-input/10 border border-border text-sm"
              />
              <button onClick={handleSavePreset} className="comp-image-editor-preset-section__save-btn comp-image-editor-preset-section__save-btn--confirm flex items-center justify-center size-6 rounded hover:bg-foreground/[0.06]">
                <Check size={12} />
              </button>
              <button onClick={() => setShowNameInput(false)} className="comp-image-editor-preset-section__save-btn comp-image-editor-preset-section__save-btn--cancel flex items-center justify-center size-6 rounded hover:bg-foreground/[0.06]">
                <X size={12} />
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowNameInput(true)}
              disabled={!hasNonDefault}
              className="comp-image-editor-preset-section__add flex items-center gap-1.5 text-sm opacity-60 hover:opacity-100 disabled:opacity-20 mt-1"
            >
              <Plus size={12} /> Save Preset
            </button>
          )}
        </div>
      )}
    </>
  );
}
