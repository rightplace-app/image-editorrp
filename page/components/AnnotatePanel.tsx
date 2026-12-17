import {
  ArrowRight,
  Spline,
  MessageSquare,
  Square,
  Circle,
  Pencil,
  Type,
  Hash,
  CloudFog,
  Grid3X3,
} from "lucide-react";
import type { AnnotateSubTool } from "../stores/imageEditorAtoms.js";
import { RangeSlider } from "./RangeSlider";

const SUB_TOOLS: { id: AnnotateSubTool; icon: React.ComponentType<{ size?: number }>; label: string }[] = [
  { id: "arrow", icon: ArrowRight, label: "Arrow" },
  { id: "curved-arrow", icon: Spline, label: "Curved Arrow" },
  { id: "callout", icon: MessageSquare, label: "Callout" },
  { id: "rect-highlight", icon: Square, label: "Rect Highlight" },
  { id: "ellipse-highlight", icon: Circle, label: "Ellipse Highlight" },
  { id: "freehand", icon: Pencil, label: "Freehand" },
  { id: "text-label", icon: Type, label: "Text Label" },
  { id: "numbered-marker", icon: Hash, label: "Marker" },
  { id: "blur-region", icon: CloudFog, label: "Blur Region" },
  { id: "pixelate-region", icon: Grid3X3, label: "Pixelate Region" },
];

const PRESET_COLORS = [
  "#ff3b30", "#ff9500", "#ffcc00", "#34c759",
  "#5ac8fa", "#007aff", "#af52de", "#ffffff",
];

interface AnnotatePanelProps {
  subTool: AnnotateSubTool;
  onSubToolChange: (t: AnnotateSubTool) => void;
  color: string;
  onColorChange: (c: string) => void;
  thickness: number;
  onThicknessChange: (t: number) => void;
  opacity: number;
  onOpacityChange: (o: number) => void;
  arrowHeadSize: number;
  onArrowHeadSizeChange: (s: number) => void;
  calloutText: string;
  onCalloutTextChange: (t: string) => void;
  labelText: string;
  onLabelTextChange: (t: string) => void;
  markerNumber: number;
  onMarkerNumberChange: (n: number) => void;
  blurStrength: number;
  onBlurStrengthChange: (s: number) => void;
  pixelateSize: number;
  onPixelateSizeChange: (s: number) => void;
}

const isArrowTool = (t: AnnotateSubTool) => t === "arrow" || t === "curved-arrow";
const isHighlightTool = (t: AnnotateSubTool) => t === "rect-highlight" || t === "ellipse-highlight";
const isEffectTool = (t: AnnotateSubTool) => t === "blur-region" || t === "pixelate-region";

export function AnnotatePanel({
  subTool,
  onSubToolChange,
  color,
  onColorChange,
  thickness,
  onThicknessChange,
  opacity,
  onOpacityChange,
  arrowHeadSize,
  onArrowHeadSizeChange,
  calloutText,
  onCalloutTextChange,
  labelText,
  onLabelTextChange,
  markerNumber,
  onMarkerNumberChange,
  blurStrength,
  onBlurStrengthChange,
  pixelateSize,
  onPixelateSizeChange,
}: AnnotatePanelProps) {
  return (
    <div className="comp-image-editor-annotate flex flex-col gap-3 px-3 py-2">
      {/* Sub-tool strip */}
      <div className="comp-image-editor-annotate__tools flex flex-wrap gap-0.5">
        {SUB_TOOLS.map((t) => (
          <button
            key={t.id}
            onClick={() => onSubToolChange(t.id)}
            title={t.label}
            className={`comp-image-editor-annotate__tool ${subTool === t.id ? "comp-image-editor-annotate__tool--active" : ""} flex size-7 items-center justify-center rounded-md ${
              subTool === t.id ? "bg-foreground/10" : "hover:bg-foreground/[0.06]"
            }`}
          >
            <t.icon size={14} />
          </button>
        ))}
      </div>

      {/* Color palette */}
      {!isEffectTool(subTool) && (
        <div className="comp-image-editor-annotate__field">
          <div className="comp-image-editor-annotate__label text-[10px] opacity-50 mb-1">Color</div>
          <div className="comp-image-editor-annotate__swatches flex items-center gap-1">
            {PRESET_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => onColorChange(c)}
                className={`comp-image-editor-annotate__swatch ${color === c ? "comp-image-editor-annotate__swatch--active" : ""} size-5 rounded-full border ${
                  color === c ? "border-foreground" : "border-border/50"
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => onColorChange(e.target.value)}
              className="comp-image-editor-annotate__color-picker size-5 rounded cursor-pointer border-0 p-0"
            />
          </div>
        </div>
      )}

      {/* Arrow tools */}
      {isArrowTool(subTool) && (
        <>
          <RangeSlider label="Thickness" value={thickness} onChange={onThicknessChange} min={1} max={20} />
          <RangeSlider label="Head Size" value={arrowHeadSize} onChange={onArrowHeadSizeChange} min={5} max={30} />
          <RangeSlider label="Opacity" value={Math.round(opacity * 100)} onChange={(v) => onOpacityChange(v / 100)} min={0} max={100} />
        </>
      )}

      {/* Callout */}
      {subTool === "callout" && (
        <>
          <div className="comp-image-editor-annotate__field">
            <div className="comp-image-editor-annotate__label text-[10px] opacity-50 mb-1">Text</div>
            <input
              type="text"
              value={calloutText}
              onChange={(e) => onCalloutTextChange(e.target.value)}
              placeholder="Callout text"
              className="comp-image-editor-annotate__input w-full text-sm bg-foreground/5 rounded px-2 py-1 outline-none border border-border/30 focus:border-primary/50"
            />
          </div>
          <RangeSlider label="Opacity" value={Math.round(opacity * 100)} onChange={(v) => onOpacityChange(v / 100)} min={0} max={100} />
        </>
      )}

      {/* Highlights */}
      {isHighlightTool(subTool) && (
        <RangeSlider label="Opacity" value={Math.round(opacity * 100)} onChange={(v) => onOpacityChange(v / 100)} min={0} max={100} />
      )}

      {/* Freehand */}
      {subTool === "freehand" && (
        <>
          <RangeSlider label="Thickness" value={thickness} onChange={onThicknessChange} min={1} max={20} />
          <RangeSlider label="Opacity" value={Math.round(opacity * 100)} onChange={(v) => onOpacityChange(v / 100)} min={0} max={100} />
        </>
      )}

      {/* Text label */}
      {subTool === "text-label" && (
        <>
          <div className="comp-image-editor-annotate__field">
            <div className="comp-image-editor-annotate__label text-[10px] opacity-50 mb-1">Label Text</div>
            <input
              type="text"
              value={labelText}
              onChange={(e) => onLabelTextChange(e.target.value)}
              placeholder="Label"
              className="comp-image-editor-annotate__input w-full text-sm bg-foreground/5 rounded px-2 py-1 outline-none border border-border/30 focus:border-primary/50"
            />
          </div>
          <RangeSlider label="Font Size" value={thickness} onChange={onThicknessChange} min={1} max={20} />
          <RangeSlider label="Opacity" value={Math.round(opacity * 100)} onChange={(v) => onOpacityChange(v / 100)} min={0} max={100} />
        </>
      )}

      {/* Numbered marker */}
      {subTool === "numbered-marker" && (
        <>
          <div className="comp-image-editor-annotate__row flex items-center gap-2">
            <span className="comp-image-editor-annotate__label text-[10px] opacity-50">Number</span>
            <input
              type="number"
              min={1}
              max={999}
              value={markerNumber}
              onChange={(e) => onMarkerNumberChange(parseInt(e.target.value, 10) || 1)}
              className="comp-image-editor-annotate__input comp-image-editor-annotate__input--number w-14 text-sm bg-foreground/5 rounded px-2 py-1 outline-none border border-border/30 focus:border-primary/50 tabular-nums"
            />
          </div>
          <RangeSlider label="Size" value={thickness} onChange={onThicknessChange} min={1} max={20} />
        </>
      )}

      {/* Blur region */}
      {subTool === "blur-region" && (
        <RangeSlider label="Blur Strength" value={blurStrength} onChange={onBlurStrengthChange} min={1} max={32} />
      )}

      {/* Pixelate region */}
      {subTool === "pixelate-region" && (
        <RangeSlider label="Block Size" value={pixelateSize} onChange={onPixelateSizeChange} min={2} max={32} />
      )}
    </div>
  );
}
