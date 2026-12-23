import { useState, useCallback } from "react";
import { RangeSlider } from "./RangeSlider";

interface SkewPanelProps {
  onApply: (shearX: number, shearY: number) => void;
  onCancel: () => void;
  onPreview: (shearX: number, shearY: number) => void;
}

export function SkewPanel({ onApply, onCancel, onPreview }: SkewPanelProps) {
  const [shearX, setShearX] = useState(0);
  const [shearY, setShearY] = useState(0);

  const handleShearX = useCallback(
    (v: number) => {
      setShearX(v);
      onPreview(v / 100, shearY / 100);
    },
    [shearY, onPreview],
  );

  const handleShearY = useCallback(
    (v: number) => {
      setShearY(v);
      onPreview(shearX / 100, v / 100);
    },
    [shearX, onPreview],
  );

  const handleReset = useCallback(() => {
    setShearX(0);
    setShearY(0);
    onPreview(0, 0);
  }, [onPreview]);

  return (
    <div className="comp-image-editor-skew flex flex-col gap-3 px-3 py-2">
      <h3 className="comp-image-editor-skew__title text-sm font-medium opacity-70">
        Skew / Perspective
      </h3>

      <RangeSlider
        label="Horizontal Skew"
        value={shearX}
        min={-50}
        max={50}
        onChange={handleShearX}
      />

      <RangeSlider
        label="Vertical Skew"
        value={shearY}
        min={-50}
        max={50}
        onChange={handleShearY}
      />

      <div className="comp-image-editor-skew__buttons flex gap-2 mt-1">
        <button
          className="comp-image-editor-skew__btn comp-image-editor-skew__btn--reset flex-1 text-sm px-3 py-1.5 rounded hover:bg-foreground/10"
          onClick={handleReset}
        >
          Reset
        </button>
        <button
          className="comp-image-editor-skew__btn comp-image-editor-skew__btn--cancel flex-1 text-sm px-3 py-1.5 rounded border border-border hover:bg-foreground/10"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          className="comp-image-editor-skew__btn comp-image-editor-skew__btn--apply flex-1 text-sm px-3 py-1.5 rounded bg-primary text-primary-foreground hover:bg-primary/90"
          onClick={() => onApply(shearX / 100, shearY / 100)}
        >
          Apply
        </button>
      </div>
    </div>
  );
}
