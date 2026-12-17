import { useState } from "react";
import { Button } from "@rightplace/ui";
import { RangeSlider } from "./RangeSlider";

interface RotatePanelProps {
  onApply: (angle: number) => void;
  onCancel: () => void;
  onPreview: (angle: number) => void;
  isActive?: boolean;
}

export function RotatePanel({ onApply, onCancel, onPreview, isActive = true }: RotatePanelProps) {
  const [angle, setAngle] = useState(0);

  const updateAngle = (deg: number) => {
    setAngle(deg);
    if (isActive) onPreview(deg);
  };

  return (
    <div className="comp-image-editor-rotate flex flex-col gap-3 p-3">

      <RangeSlider
        label="Angle"
        value={angle}
        onChange={updateAngle}
        min={-180}
        max={180}
      />

      <input
        type="number"
        value={angle}
        onChange={(e) => updateAngle(Number(e.target.value) || 0)}
        min={-180}
        max={180}
        step={0.5}
        className="comp-image-editor-rotate__angle-input w-full h-8 px-2 rounded-md bg-input/10 border border-border tabular-nums"
      />

      {/* Quick presets */}
      <div className="comp-image-editor-rotate__presets flex gap-1">
        {[-90, -45, 0, 45, 90].map((deg) => (
          <button
            key={deg}
            onClick={() => updateAngle(deg)}
            className={`comp-image-editor-rotate__preset ${angle === deg ? "comp-image-editor-rotate__preset--active" : ""} flex-1 px-1 py-1 rounded text-sm text-center ${
              angle === deg ? "bg-foreground/10 font-medium" : "hover:bg-foreground/[0.04]"
            }`}
          >
            {deg}°
          </button>
        ))}
      </div>

      <p className="comp-image-editor-rotate__hint text-[10px] opacity-50">Hold Shift to snap to 15° increments</p>

      <div className="comp-image-editor-rotate__buttons flex gap-2">
        <Button variant="outline" size="sm" className="comp-image-editor-rotate__btn comp-image-editor-rotate__btn--cancel flex-1" onClick={() => { onPreview(0); onCancel(); }}>
          Cancel
        </Button>
        <Button size="sm" className="comp-image-editor-rotate__btn comp-image-editor-rotate__btn--apply flex-1" onClick={() => onApply(angle)} disabled={angle === 0}>
          Apply
        </Button>
      </div>
    </div>
  );
}
