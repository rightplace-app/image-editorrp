export function RangeSlider({
  label,
  value,
  onChange,
  min = -100,
  max = 100,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <div className="comp-image-editor-range-slider flex flex-col gap-1.5">
      <div className="comp-image-editor-range-slider__header flex items-center justify-between">
        <span className="comp-image-editor-range-slider__label text-sm">{label}</span>
        <span className="comp-image-editor-range-slider__value text-sm tabular-nums w-8 text-right">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="comp-image-editor-range-slider__input w-full accent-primary h-1"
      />
    </div>
  );
}
