import {
  Square,
  Circle,
  Lasso,
  Pentagon,
  Wand2,
  HelpCircle,
} from "lucide-react";
import type { SelectSubTool } from "../stores/imageEditorAtoms.js";
import { RangeSlider } from "./RangeSlider";

const SUB_TOOLS: { id: SelectSubTool; icon: React.ComponentType<{ size?: number }>; label: string }[] = [
  { id: "rectangular", icon: Square, label: "Rectangular" },
  { id: "elliptical", icon: Circle, label: "Elliptical" },
  { id: "lasso", icon: Lasso, label: "Lasso" },
  { id: "polygonal", icon: Pentagon, label: "Polygonal" },
  { id: "magic-wand", icon: Wand2, label: "Magic Wand" },
];

interface SelectPanelProps {
  subTool: SelectSubTool;
  onSubToolChange: (t: SelectSubTool) => void;
  selectMode: "replace" | "add" | "subtract" | "intersect";
  onSelectModeChange: (m: "replace" | "add" | "subtract" | "intersect") => void;
  featherRadius: number;
  onFeatherRadiusChange: (r: number) => void;
  wandTolerance: number;
  onWandToleranceChange: (t: number) => void;
  onSelectAll: () => void;
  onDeselect: () => void;
  onInvertSelection: () => void;
  onCopySelection: () => void;
  onCutSelection: () => void;
  onDeleteSelection: () => void;
  onFillSelection: () => void;
  hasSelection: boolean;
  processing?: boolean;
}

export function SelectPanel({
  subTool,
  onSubToolChange,
  selectMode,
  onSelectModeChange,
  featherRadius,
  onFeatherRadiusChange,
  wandTolerance,
  onWandToleranceChange,
  onSelectAll,
  onDeselect,
  onInvertSelection,
  onCopySelection,
  onCutSelection,
  onDeleteSelection,
  onFillSelection,
  hasSelection,
  processing,
}: SelectPanelProps) {
  return (
    <div className={`comp-image-editor-select ${processing ? "comp-image-editor-select--processing" : ""} flex flex-col gap-3 px-3 py-2 ${processing ? "pointer-events-none opacity-70" : ""}`}>
      {/* Sub-tool strip */}
      <div className="comp-image-editor-select__tools flex gap-0.5">
        {SUB_TOOLS.map((t) => (
          <button
            key={t.id}
            onClick={() => onSubToolChange(t.id)}
            title={t.label}
            className={`comp-image-editor-select__tool ${subTool === t.id ? "comp-image-editor-select__tool--active" : ""} flex size-7 items-center justify-center rounded-md ${
              subTool === t.id ? "bg-foreground/10" : "hover:bg-foreground/[0.06]"
            }`}
          >
            <t.icon size={14} />
          </button>
        ))}
      </div>

      {/* Mode buttons */}
      <div className="comp-image-editor-select__field">
        <div className="comp-image-editor-select__mode-header flex items-center gap-1 mb-1">
          <span className="comp-image-editor-select__label text-[10px] opacity-50">Mode</span>
          <span className="comp-image-editor-select__help group relative">
            <HelpCircle size={11} className="opacity-30 hover:opacity-60 cursor-help" />
            <span className="comp-image-editor-select__mode-tooltip pointer-events-none absolute left-0 top-full mt-1.5 hidden w-48 rounded bg-popover px-2.5 py-2 text-[10px] leading-relaxed text-popover-foreground shadow-md border border-border group-hover:block z-50">
              <b>Replace</b> — New selection replaces existing<br />
              <b>Add</b> — Adds to the current selection<br />
              <b>Subtract</b> — Removes from the current selection<br />
              <b>Intersect</b> — Keeps only the overlapping area
            </span>
          </span>
        </div>
        <div className="comp-image-editor-select__modes flex gap-1">
          {(["replace", "add", "subtract", "intersect"] as const).map((m) => (
            <button
              key={m}
              onClick={() => onSelectModeChange(m)}
              className={`comp-image-editor-select__mode ${selectMode === m ? "comp-image-editor-select__mode--active" : ""} flex-1 text-[10px] py-1 rounded border capitalize ${
                selectMode === m ? "bg-foreground/10 border-foreground/20" : "border-border/30 hover:bg-foreground/[0.04]"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Feather */}
      <RangeSlider label="Feather" value={featherRadius} onChange={onFeatherRadiusChange} min={0} max={50} />

      {/* Tolerance (magic wand only) */}
      {subTool === "magic-wand" && (
        <RangeSlider label="Tolerance" value={wandTolerance} onChange={onWandToleranceChange} min={0} max={255} />
      )}

      {/* Selection actions */}
      <div className="comp-image-editor-select__field">
        <div className="comp-image-editor-select__label text-[10px] opacity-50 mb-1">Selection</div>
        <div className="comp-image-editor-select__actions flex flex-wrap gap-1">
          <button
            onClick={onSelectAll}
            className="comp-image-editor-select__action text-[10px] px-2 py-1 rounded border border-border/30 hover:bg-foreground/[0.04]"
          >
            Select All
          </button>
          <button
            onClick={onDeselect}
            disabled={!hasSelection}
            className="comp-image-editor-select__action text-[10px] px-2 py-1 rounded border border-border/30 hover:bg-foreground/[0.04] disabled:opacity-30"
          >
            Deselect
          </button>
          <button
            onClick={onInvertSelection}
            disabled={!hasSelection}
            className="comp-image-editor-select__action text-[10px] px-2 py-1 rounded border border-border/30 hover:bg-foreground/[0.04] disabled:opacity-30"
          >
            Invert
          </button>
        </div>
      </div>

      {/* Operations */}
      {hasSelection && (
        <div className="comp-image-editor-select__field">
          <div className="comp-image-editor-select__label text-[10px] opacity-50 mb-1">Operations</div>
          <div className="comp-image-editor-select__operations flex flex-wrap gap-1">
            <button
              onClick={onCopySelection}
              className="comp-image-editor-select__action comp-image-editor-select__action--copy text-[10px] px-2 py-1 rounded border border-border/30 hover:bg-foreground/[0.04]"
            >
              Copy
            </button>
            <button
              onClick={onCutSelection}
              className="comp-image-editor-select__action comp-image-editor-select__action--cut text-[10px] px-2 py-1 rounded border border-border/30 hover:bg-foreground/[0.04]"
            >
              Cut
            </button>
            <button
              onClick={onDeleteSelection}
              className="comp-image-editor-select__action comp-image-editor-select__action--delete text-[10px] px-2 py-1 rounded border border-border/30 hover:bg-foreground/[0.04]"
            >
              Delete
            </button>
            <button
              onClick={onFillSelection}
              className="comp-image-editor-select__action comp-image-editor-select__action--fill text-[10px] px-2 py-1 rounded border border-border/30 hover:bg-foreground/[0.04]"
            >
              Fill
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
