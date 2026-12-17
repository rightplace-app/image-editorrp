import {
  Brush,
  Eraser,
  Square,
  Circle,
  Minus,
  Hexagon,
  Star,
  PenTool,
  PaintBucket,
  Blend,
} from "lucide-react";
import type { DrawSubTool } from "../stores/imageEditorAtoms.js";
import { RangeSlider } from "./RangeSlider";

const SUB_TOOLS: { id: DrawSubTool; icon: React.ComponentType<{ size?: number }>; label: string }[] = [
  { id: "brush", icon: Brush, label: "Brush" },
  { id: "eraser", icon: Eraser, label: "Eraser" },
  { id: "rectangle", icon: Square, label: "Rectangle" },
  { id: "ellipse", icon: Circle, label: "Ellipse" },
  { id: "line", icon: Minus, label: "Line" },
  { id: "polygon", icon: Hexagon, label: "Polygon" },
  { id: "star", icon: Star, label: "Star" },
  { id: "pen", icon: PenTool, label: "Pen" },
  { id: "fill", icon: PaintBucket, label: "Fill" },
  { id: "gradient", icon: Blend, label: "Gradient" },
];

interface DrawPanelProps {
  subTool: DrawSubTool;
  onSubToolChange: (t: DrawSubTool) => void;
  brushColor: string;
  brushSize: number;
  onColorChange: (color: string) => void;
  onSizeChange: (size: number) => void;
  // Shape options
  shapeFill: boolean;
  shapeFillColor: string;
  shapeStroke: boolean;
  shapeStrokeColor: string;
  shapeStrokeWidth: number;
  shapeOpacity: number;
  rectCornerRadius: number;
  onShapeFillToggle: () => void;
  onShapeFillColorChange: (c: string) => void;
  onShapeStrokeToggle: () => void;
  onShapeStrokeColorChange: (c: string) => void;
  onShapeStrokeWidthChange: (w: number) => void;
  onShapeOpacityChange: (o: number) => void;
  onRectCornerRadiusChange: (r: number) => void;
  // Polygon
  polygonSides: number;
  onPolygonSidesChange: (s: number) => void;
  // Star
  starPoints: number;
  starInnerRatio: number;
  onStarPointsChange: (p: number) => void;
  onStarInnerRatioChange: (r: number) => void;
  // Fill
  fillTolerance: number;
  onFillToleranceChange: (t: number) => void;
  // Line
  lineCap: CanvasLineCap;
  onLineCapChange: (c: CanvasLineCap) => void;
  // Gradient
  gradientType: "linear" | "radial";
  gradientStartColor: string;
  gradientEndColor: string;
  onGradientTypeChange: (t: "linear" | "radial") => void;
  onGradientStartColorChange: (c: string) => void;
  onGradientEndColorChange: (c: string) => void;
}

const isShapeTool = (t: DrawSubTool) =>
  t === "rectangle" || t === "ellipse" || t === "polygon" || t === "star";

export function DrawPanel({
  subTool,
  onSubToolChange,
  brushColor,
  brushSize,
  onColorChange,
  onSizeChange,
  shapeFill,
  shapeFillColor,
  shapeStroke,
  shapeStrokeColor,
  shapeStrokeWidth,
  shapeOpacity,
  rectCornerRadius,
  onShapeFillToggle,
  onShapeFillColorChange,
  onShapeStrokeToggle,
  onShapeStrokeColorChange,
  onShapeStrokeWidthChange,
  onShapeOpacityChange,
  onRectCornerRadiusChange,
  polygonSides,
  onPolygonSidesChange,
  starPoints,
  starInnerRatio,
  onStarPointsChange,
  onStarInnerRatioChange,
  fillTolerance,
  onFillToleranceChange,
  lineCap,
  onLineCapChange,
  gradientType,
  gradientStartColor,
  gradientEndColor,
  onGradientTypeChange,
  onGradientStartColorChange,
  onGradientEndColorChange,
}: DrawPanelProps) {
  return (
    <div className="comp-image-editor-draw flex flex-col gap-3 p-3">
      {/* Sub-tool strip */}
      <div className="comp-image-editor-draw__tools flex flex-wrap gap-0.5">
        {SUB_TOOLS.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            title={label}
            onClick={() => onSubToolChange(id)}
            className={`comp-image-editor-draw__tool ${subTool === id ? "comp-image-editor-draw__tool--active" : ""} flex size-7 items-center justify-center rounded-md ${
              subTool === id ? "bg-foreground/10" : "hover:bg-foreground/[0.06]"
            }`}
          >
            <Icon size={14} />
          </button>
        ))}
      </div>

      <div className="comp-image-editor-draw__divider border-t border-border/30" />

      {/* Brush / Eraser options */}
      {(subTool === "brush" || subTool === "eraser") && (
        <>
          {subTool === "brush" && (
            <div className="comp-image-editor-draw__field flex flex-col gap-2">
              <span className="comp-image-editor-draw__label text-sm">Color</span>
              <div className="comp-image-editor-draw__color-row flex items-center gap-2">
                <input
                  type="color"
                  value={brushColor}
                  onChange={(e) => onColorChange(e.target.value)}
                  className="comp-image-editor-draw__color-picker w-8 h-8 rounded border border-border cursor-pointer bg-transparent"
                />
                <input
                  type="text"
                  value={brushColor}
                  onChange={(e) => onColorChange(e.target.value)}
                  className="comp-image-editor-draw__hex-input flex-1 h-8 px-2 rounded-md bg-input/10 border border-border text-sm"
                />
              </div>
            </div>
          )}
          <RangeSlider label="Size" value={brushSize} onChange={onSizeChange} min={1} max={100} />
        </>
      )}

      {/* Shape options (rect, ellipse, polygon, star) */}
      {isShapeTool(subTool) && (
        <>
          <div className="comp-image-editor-draw__shape-options flex flex-col gap-2">
            <label className="comp-image-editor-draw__checkbox-row flex items-center gap-2 text-sm">
              <input type="checkbox" checked={shapeFill} onChange={onShapeFillToggle} className="comp-image-editor-draw__checkbox accent-primary" />
              <span className="comp-image-editor-draw__label">Fill</span>
              {shapeFill && (
                <input
                  type="color"
                  value={shapeFillColor}
                  onChange={(e) => onShapeFillColorChange(e.target.value)}
                  className="comp-image-editor-draw__color-picker comp-image-editor-draw__color-picker--inline w-6 h-6 rounded border border-border cursor-pointer bg-transparent ml-auto"
                />
              )}
            </label>
            <label className="comp-image-editor-draw__checkbox-row flex items-center gap-2 text-sm">
              <input type="checkbox" checked={shapeStroke} onChange={onShapeStrokeToggle} className="comp-image-editor-draw__checkbox accent-primary" />
              <span className="comp-image-editor-draw__label">Stroke</span>
              {shapeStroke && (
                <input
                  type="color"
                  value={shapeStrokeColor}
                  onChange={(e) => onShapeStrokeColorChange(e.target.value)}
                  className="comp-image-editor-draw__color-picker comp-image-editor-draw__color-picker--inline w-6 h-6 rounded border border-border cursor-pointer bg-transparent ml-auto"
                />
              )}
            </label>
          </div>
          {shapeStroke && (
            <RangeSlider label="Stroke Width" value={shapeStrokeWidth} onChange={onShapeStrokeWidthChange} min={1} max={50} />
          )}
          <RangeSlider label="Opacity" value={Math.round(shapeOpacity * 100)} onChange={(v) => onShapeOpacityChange(v / 100)} min={0} max={100} />
          {subTool === "rectangle" && (
            <RangeSlider label="Corner Radius" value={rectCornerRadius} onChange={onRectCornerRadiusChange} min={0} max={200} />
          )}
          {subTool === "polygon" && (
            <div className="comp-image-editor-draw__field flex flex-col gap-1.5">
              <div className="comp-image-editor-draw__sides-row flex items-center justify-between">
                <span className="comp-image-editor-draw__label text-sm">Sides</span>
                <input
                  type="number"
                  value={polygonSides}
                  onChange={(e) => onPolygonSidesChange(Math.max(3, Math.min(64, parseInt(e.target.value) || 3)))}
                  min={3}
                  max={64}
                  className="comp-image-editor-draw__number-input w-14 h-6 px-1 text-sm text-right rounded-md bg-input/10 border border-border tabular-nums"
                />
              </div>
            </div>
          )}
          {subTool === "star" && (
            <>
              <div className="comp-image-editor-draw__field flex flex-col gap-1.5">
                <div className="comp-image-editor-draw__points-row flex items-center justify-between">
                  <span className="comp-image-editor-draw__label text-sm">Points</span>
                  <input
                    type="number"
                    value={starPoints}
                    onChange={(e) => onStarPointsChange(Math.max(3, Math.min(32, parseInt(e.target.value) || 5)))}
                    min={3}
                    max={32}
                    className="comp-image-editor-draw__number-input w-14 h-6 px-1 text-sm text-right rounded-md bg-input/10 border border-border tabular-nums"
                  />
                </div>
              </div>
              <RangeSlider
                label="Inner Ratio"
                value={Math.round(starInnerRatio * 100)}
                onChange={(v) => onStarInnerRatioChange(v / 100)}
                min={10}
                max={90}
              />
            </>
          )}
        </>
      )}

      {/* Line options */}
      {subTool === "line" && (
        <>
          <div className="comp-image-editor-draw__field flex flex-col gap-2">
            <span className="comp-image-editor-draw__label text-sm">Color</span>
            <div className="comp-image-editor-draw__color-row flex items-center gap-2">
              <input
                type="color"
                value={brushColor}
                onChange={(e) => onColorChange(e.target.value)}
                className="comp-image-editor-draw__color-picker w-8 h-8 rounded border border-border cursor-pointer bg-transparent"
              />
              <input
                type="text"
                value={brushColor}
                onChange={(e) => onColorChange(e.target.value)}
                className="comp-image-editor-draw__hex-input flex-1 h-8 px-2 rounded-md bg-input/10 border border-border text-sm"
              />
            </div>
          </div>
          <RangeSlider label="Thickness" value={brushSize} onChange={onSizeChange} min={1} max={50} />
          <RangeSlider label="Opacity" value={Math.round(shapeOpacity * 100)} onChange={(v) => onShapeOpacityChange(v / 100)} min={0} max={100} />
          <div className="comp-image-editor-draw__field flex flex-col gap-1.5">
            <span className="comp-image-editor-draw__label text-sm">Line Cap</span>
            <div className="comp-image-editor-draw__cap-options flex gap-1">
              {(["round", "butt"] as CanvasLineCap[]).map((cap) => (
                <button
                  key={cap}
                  onClick={() => onLineCapChange(cap)}
                  className={`comp-image-editor-draw__cap ${lineCap === cap ? "comp-image-editor-draw__cap--active" : ""} flex-1 h-7 text-sm rounded-md border border-border ${
                    lineCap === cap ? "bg-foreground/10" : "hover:bg-foreground/[0.06]"
                  }`}
                >
                  {cap.charAt(0).toUpperCase() + cap.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Pen options */}
      {subTool === "pen" && (
        <>
          <div className="comp-image-editor-draw__shape-options flex flex-col gap-2">
            <label className="comp-image-editor-draw__checkbox-row flex items-center gap-2 text-sm">
              <input type="checkbox" checked={shapeFill} onChange={onShapeFillToggle} className="comp-image-editor-draw__checkbox accent-primary" />
              <span className="comp-image-editor-draw__label">Fill</span>
              {shapeFill && (
                <input
                  type="color"
                  value={shapeFillColor}
                  onChange={(e) => onShapeFillColorChange(e.target.value)}
                  className="comp-image-editor-draw__color-picker comp-image-editor-draw__color-picker--inline w-6 h-6 rounded border border-border cursor-pointer bg-transparent ml-auto"
                />
              )}
            </label>
            <label className="comp-image-editor-draw__checkbox-row flex items-center gap-2 text-sm">
              <input type="checkbox" checked={shapeStroke} onChange={onShapeStrokeToggle} className="comp-image-editor-draw__checkbox accent-primary" />
              <span className="comp-image-editor-draw__label">Stroke</span>
              {shapeStroke && (
                <input
                  type="color"
                  value={shapeStrokeColor}
                  onChange={(e) => onShapeStrokeColorChange(e.target.value)}
                  className="comp-image-editor-draw__color-picker comp-image-editor-draw__color-picker--inline w-6 h-6 rounded border border-border cursor-pointer bg-transparent ml-auto"
                />
              )}
            </label>
          </div>
          {shapeStroke && (
            <RangeSlider label="Stroke Width" value={shapeStrokeWidth} onChange={onShapeStrokeWidthChange} min={1} max={50} />
          )}
          <p className="comp-image-editor-draw__hint text-[10px] opacity-50 leading-tight">
            Click to add points. Click+drag for curves. Click first point or press Enter to close. Esc to cancel.
          </p>
        </>
      )}

      {/* Fill/bucket options */}
      {subTool === "fill" && (
        <>
          <div className="comp-image-editor-draw__field flex flex-col gap-2">
            <span className="comp-image-editor-draw__label text-sm">Color</span>
            <div className="comp-image-editor-draw__color-row flex items-center gap-2">
              <input
                type="color"
                value={brushColor}
                onChange={(e) => onColorChange(e.target.value)}
                className="comp-image-editor-draw__color-picker w-8 h-8 rounded border border-border cursor-pointer bg-transparent"
              />
              <input
                type="text"
                value={brushColor}
                onChange={(e) => onColorChange(e.target.value)}
                className="comp-image-editor-draw__hex-input flex-1 h-8 px-2 rounded-md bg-input/10 border border-border text-sm"
              />
            </div>
          </div>
          <RangeSlider label="Tolerance" value={fillTolerance} onChange={onFillToleranceChange} min={0} max={255} />
        </>
      )}

      {/* Gradient options */}
      {subTool === "gradient" && (
        <>
          <div className="comp-image-editor-draw__field flex flex-col gap-1.5">
            <span className="comp-image-editor-draw__label text-sm">Type</span>
            <div className="comp-image-editor-draw__type-options flex gap-1">
              {(["linear", "radial"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => onGradientTypeChange(t)}
                  className={`comp-image-editor-draw__type ${gradientType === t ? "comp-image-editor-draw__type--active" : ""} flex-1 h-7 text-sm rounded-md border border-border ${
                    gradientType === t ? "bg-foreground/10" : "hover:bg-foreground/[0.06]"
                  }`}
                >
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="comp-image-editor-draw__field flex flex-col gap-2">
            <span className="comp-image-editor-draw__label text-sm">Start Color</span>
            <input
              type="color"
              value={gradientStartColor}
              onChange={(e) => onGradientStartColorChange(e.target.value)}
              className="comp-image-editor-draw__color-picker comp-image-editor-draw__color-picker--full w-full h-7 rounded border border-border cursor-pointer bg-transparent"
            />
          </div>
          <div className="comp-image-editor-draw__field flex flex-col gap-2">
            <span className="comp-image-editor-draw__label text-sm">End Color</span>
            <input
              type="color"
              value={gradientEndColor}
              onChange={(e) => onGradientEndColorChange(e.target.value)}
              className="comp-image-editor-draw__color-picker comp-image-editor-draw__color-picker--full w-full h-7 rounded border border-border cursor-pointer bg-transparent"
            />
          </div>
          <RangeSlider label="Opacity" value={Math.round(shapeOpacity * 100)} onChange={(v) => onShapeOpacityChange(v / 100)} min={0} max={100} />
        </>
      )}
    </div>
  );
}
