import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@rightplace/ui";
import { computeHistogram } from "../lib/imageFilters.js";

interface LevelsPanelProps {
  getImageData: () => ImageData | null;
  onPreview: (config: { blackPoint: number; whitePoint: number; gamma: number; channel: "all" | "r" | "g" | "b" } | null) => void;
  onApply: (blackPoint: number, whitePoint: number, gamma: number, channel: "all" | "r" | "g" | "b") => void;
  onCancel: () => void;
  isActive?: boolean;
}

export function LevelsPanel({ getImageData, onPreview, onApply, onCancel, isActive = true }: LevelsPanelProps) {
  const [channel, setChannel] = useState<"all" | "r" | "g" | "b">("all");
  const [blackPoint, setBlackPoint] = useState(0);
  const [whitePoint, setWhitePoint] = useState(255);
  const [gamma, setGamma] = useState(1.0);
  const histCanvasRef = useRef<HTMLCanvasElement>(null);

  // Compute and draw histogram on mount
  useEffect(() => {
    const data = getImageData();
    if (!data) return;
    const hist = computeHistogram(data);
    drawHistogram(histCanvasRef.current, hist, channel);
  }, [getImageData, channel]);

  // Live preview
  useEffect(() => {
    if (!isActive) { onPreview(null); return; }
    if (blackPoint === 0 && whitePoint === 255 && gamma === 1.0) {
      onPreview(null);
    } else {
      onPreview({ blackPoint, whitePoint, gamma, channel });
    }
  }, [blackPoint, whitePoint, gamma, channel, onPreview, isActive]);

  const handleReset = useCallback(() => {
    setBlackPoint(0);
    setWhitePoint(255);
    setGamma(1.0);
    onPreview(null);
  }, [onPreview]);

  const handleApply = useCallback(() => {
    onApply(blackPoint, whitePoint, gamma, channel);
    handleReset();
  }, [onApply, blackPoint, whitePoint, gamma, channel, handleReset]);

  const isModified = blackPoint !== 0 || whitePoint !== 255 || gamma !== 1.0;

  return (
    <div className="comp-image-editor-levels flex flex-col gap-3 p-3">

      {/* Channel selector */}
      <div className="comp-image-editor-levels__channels flex gap-1">
        {(["all", "r", "g", "b"] as const).map((ch) => (
          <button key={ch} onClick={() => setChannel(ch)}
            className={`comp-image-editor-levels__channel comp-image-editor-levels__channel--${ch} ${channel === ch ? "comp-image-editor-levels__channel--active" : ""} flex-1 px-1 py-1 rounded text-sm text-center uppercase ${
              channel === ch ? "bg-foreground/10 font-medium" : "hover:bg-foreground/[0.04]"
            }`}
          >
            {ch === "all" ? "All" : ch.toUpperCase()}
          </button>
        ))}
      </div>

      {/* Histogram */}
      <canvas ref={histCanvasRef} width={180} height={60} className="comp-image-editor-levels__histogram w-full h-[60px] rounded bg-foreground/5" />

      {/* Sliders */}
      <div className="comp-image-editor-levels__sliders flex flex-col gap-2">
        <div className="comp-image-editor-levels__slider comp-image-editor-levels__slider--black flex flex-col gap-1">
          <div className="comp-image-editor-levels__slider-header flex items-center justify-between">
            <span className="comp-image-editor-levels__label text-sm">Black</span>
            <span className="comp-image-editor-levels__value text-sm tabular-nums w-8 text-right">{blackPoint}</span>
          </div>
          <input type="range" min={0} max={254} value={blackPoint} onChange={(e) => setBlackPoint(Math.min(Number(e.target.value), whitePoint - 1))} className="comp-image-editor-levels__range w-full accent-primary h-1" />
        </div>
        <div className="comp-image-editor-levels__slider comp-image-editor-levels__slider--gamma flex flex-col gap-1">
          <div className="comp-image-editor-levels__slider-header flex items-center justify-between">
            <span className="comp-image-editor-levels__label text-sm">Gamma</span>
            <span className="comp-image-editor-levels__value text-sm tabular-nums w-8 text-right">{gamma.toFixed(1)}</span>
          </div>
          <input type="range" min={10} max={300} value={Math.round(gamma * 100)} onChange={(e) => setGamma(Number(e.target.value) / 100)} className="comp-image-editor-levels__range w-full accent-primary h-1" />
        </div>
        <div className="comp-image-editor-levels__slider comp-image-editor-levels__slider--white flex flex-col gap-1">
          <div className="comp-image-editor-levels__slider-header flex items-center justify-between">
            <span className="comp-image-editor-levels__label text-sm">White</span>
            <span className="comp-image-editor-levels__value text-sm tabular-nums w-8 text-right">{whitePoint}</span>
          </div>
          <input type="range" min={1} max={255} value={whitePoint} onChange={(e) => setWhitePoint(Math.max(Number(e.target.value), blackPoint + 1))} className="comp-image-editor-levels__range w-full accent-primary h-1" />
        </div>
      </div>

      <div className="comp-image-editor-levels__actions flex gap-2">
        <Button variant="outline" size="sm" className="comp-image-editor-levels__btn comp-image-editor-levels__btn--cancel flex-1" onClick={() => { handleReset(); onCancel(); }}>Cancel</Button>
        <Button size="sm" className="comp-image-editor-levels__btn comp-image-editor-levels__btn--apply flex-1" onClick={handleApply} disabled={!isModified}>Apply</Button>
      </div>
    </div>
  );
}

// Helper to draw histogram on a canvas
function drawHistogram(
  canvas: HTMLCanvasElement | null,
  hist: { luminance: Uint32Array; red: Uint32Array; green: Uint32Array; blue: Uint32Array },
  channel: "all" | "r" | "g" | "b",
) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d")!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const data = channel === "all" ? hist.luminance
    : channel === "r" ? hist.red : channel === "g" ? hist.green : hist.blue;

  let maxVal = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] > maxVal) maxVal = data[i];
  }
  if (maxVal === 0) return;

  const color = channel === "all" ? "rgba(200,200,200,0.6)"
    : channel === "r" ? "rgba(255,80,80,0.6)"
    : channel === "g" ? "rgba(80,200,80,0.6)" : "rgba(80,80,255,0.6)";

  ctx.fillStyle = color;
  const barW = w / 256;
  for (let i = 0; i < 256; i++) {
    const barH = (data[i] / maxVal) * h;
    ctx.fillRect(i * barW, h - barH, barW, barH);
  }
}
