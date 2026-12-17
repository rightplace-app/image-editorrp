import { useState, useEffect, useRef } from "react";
import { Button, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@rightplace/ui";
import { Link, Unlink } from "lucide-react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { useAppletUiState } from "@rightplace/applet-sdk/v2";

type ExportFormat = "png" | "jpeg" | "webp" | "avif";

interface ExportPanelProps {
  ctx: AppletCtx;
  currentDims: { w: number; h: number };
  onExport: (format: ExportFormat, quality: number, w: number, h: number) => Promise<void>;
  onCancel: () => void;
  getEstimatedSize: (format: ExportFormat, quality: number, w: number, h: number) => Promise<number | null>;
}

export function ExportPanel({ ctx, currentDims, onExport, onCancel, getEstimatedSize }: ExportPanelProps) {
  const [format, setFormat] = useAppletUiState<ExportFormat>(ctx, "image-editor:export-format", "png");
  const [quality, setQuality] = useAppletUiState<number>(ctx, "image-editor:export-quality", 92);
  const [widthStr, setWidthStr] = useState(String(currentDims.w));
  const [heightStr, setHeightStr] = useState(String(currentDims.h));
  const [lockAspect, setLockAspect] = useState(true);
  const [estimatedSize, setEstimatedSize] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const aspectRef = useRef(currentDims.w / currentDims.h);

  // Estimate file size when format/quality/dims change (debounced)
  useEffect(() => {
    const w = parseInt(widthStr, 10);
    const h = parseInt(heightStr, 10);
    if (!w || !h) return;

    const timer = setTimeout(async () => {
      const bytes = await getEstimatedSize(format, quality / 100, w, h);
      if (bytes != null) {
        if (bytes < 1024) setEstimatedSize(`${bytes} B`);
        else if (bytes < 1024 * 1024) setEstimatedSize(`${(bytes / 1024).toFixed(1)} KB`);
        else setEstimatedSize(`${(bytes / 1024 / 1024).toFixed(1)} MB`);
      } else {
        setEstimatedSize(null);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [format, quality, widthStr, heightStr, getEstimatedSize]);

  const handleWidthChange = (raw: string) => {
    setWidthStr(raw);
    const w = parseInt(raw, 10);
    if (!isNaN(w) && w > 0 && lockAspect) {
      setHeightStr(String(Math.round(w / aspectRef.current)));
    }
  };

  const handleHeightChange = (raw: string) => {
    setHeightStr(raw);
    const h = parseInt(raw, 10);
    if (!isNaN(h) && h > 0 && lockAspect) {
      setWidthStr(String(Math.round(h * aspectRef.current)));
    }
  };

  const handleExport = async () => {
    const w = parseInt(widthStr, 10);
    const h = parseInt(heightStr, 10);
    if (!w || !h) return;
    setExporting(true);
    try {
      await onExport(format, quality / 100, w, h);
    } finally {
      setExporting(false);
    }
  };

  const showQuality = format !== "png";

  return (
    <div className="comp-image-editor-export flex flex-col gap-3 p-3">

      {/* Format */}
      <div className="comp-image-editor-export__field flex flex-col gap-1">
        <span className="comp-image-editor-export__label text-sm">Format</span>
        <Select value={format} onValueChange={(v) => setFormat(v as ExportFormat)}>
          <SelectTrigger className="comp-image-editor-export__format-trigger w-full h-8">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="png">PNG (lossless)</SelectItem>
            <SelectItem value="jpeg">JPEG</SelectItem>
            <SelectItem value="webp">WebP</SelectItem>
            <SelectItem value="avif">AVIF</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Quality (not for PNG) */}
      {showQuality && (
        <div className="comp-image-editor-export__quality flex flex-col gap-1.5">
          <div className="comp-image-editor-export__quality-row flex items-center justify-between">
            <span className="comp-image-editor-export__label text-sm">Quality</span>
            <span className="comp-image-editor-export__quality-value text-sm tabular-nums w-8 text-right">{quality}%</span>
          </div>
          <input
            type="range"
            min={1}
            max={100}
            value={quality}
            onChange={(e) => setQuality(Number(e.target.value))}
            className="comp-image-editor-export__quality-slider w-full accent-primary h-1"
          />
        </div>
      )}

      {/* Dimensions */}
      <div className="comp-image-editor-export__dims flex flex-col gap-2">
        <span className="comp-image-editor-export__label text-sm">Dimensions</span>
        <div className="comp-image-editor-export__dims-row flex gap-2 items-center">
          <input
            type="text"
            inputMode="numeric"
            value={widthStr}
            onChange={(e) => handleWidthChange(e.target.value.replace(/[^\d]/g, ""))}
            className="comp-image-editor-export__dim-input w-full h-7 px-2 rounded-md bg-input/10 border border-border text-sm tabular-nums"
          />
          <span className="comp-image-editor-export__dims-sep text-sm opacity-40">×</span>
          <input
            type="text"
            inputMode="numeric"
            value={heightStr}
            onChange={(e) => handleHeightChange(e.target.value.replace(/[^\d]/g, ""))}
            className="comp-image-editor-export__dim-input w-full h-7 px-2 rounded-md bg-input/10 border border-border text-sm tabular-nums"
          />
        </div>
        <button
          onClick={() => setLockAspect(!lockAspect)}
          className={`comp-image-editor-export__lock ${lockAspect ? "comp-image-editor-export__lock--locked" : ""} flex items-center gap-2 text-sm hover:opacity-100 opacity-60`}
        >
          {lockAspect ? <Link size={12} /> : <Unlink size={12} />}
          {lockAspect ? "Locked" : "Unlocked"}
        </button>
      </div>

      {/* Estimated size */}
      {estimatedSize && (
        <div className="comp-image-editor-export__estimate text-sm opacity-50">
          Estimated: ~{estimatedSize}
        </div>
      )}

      {/* Actions */}
      <div className="comp-image-editor-export__buttons flex gap-2">
        <Button variant="outline" size="sm" className="comp-image-editor-export__btn comp-image-editor-export__btn--cancel flex-1" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" className="comp-image-editor-export__btn comp-image-editor-export__btn--export flex-1" onClick={handleExport} disabled={exporting}>
          {exporting ? "Exporting…" : "Export"}
        </Button>
      </div>
    </div>
  );
}
