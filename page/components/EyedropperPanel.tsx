interface EyedropperPanelProps {
  sampledColor: string | null;
}

export function EyedropperPanel({ sampledColor }: EyedropperPanelProps) {
  return (
    <div className="comp-image-editor-eyedropper flex flex-col gap-3 p-3">
      <p className="comp-image-editor-eyedropper__hint text-sm opacity-60">Click on the image to sample a color</p>
      {sampledColor && (
        <div className="comp-image-editor-eyedropper__result flex flex-col gap-2">
          <div className="comp-image-editor-eyedropper__sample flex items-center gap-2">
            <div className="comp-image-editor-eyedropper__swatch w-8 h-8 rounded border border-border" style={{ backgroundColor: sampledColor }} />
            <span className="comp-image-editor-eyedropper__hex text-sm">{sampledColor}</span>
          </div>
          <p className="comp-image-editor-eyedropper__note text-[10px] opacity-50">Copied to clipboard. Also set as brush color.</p>
        </div>
      )}
    </div>
  );
}
