interface ShortcutOverlayProps {
  onClose: () => void;
}

export function ShortcutOverlay({ onClose }: ShortcutOverlayProps) {
  return (
    <div
      className="comp-image-editor-shortcuts fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="comp-image-editor-shortcuts__panel bg-background border border-border rounded-xl p-6 max-w-lg w-full shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="comp-image-editor-shortcuts__title text-sm font-semibold mb-4">Keyboard Shortcuts</h2>
        <div className="comp-image-editor-shortcuts__grid grid grid-cols-2 gap-6 text-xs">
          {/* Tools */}
          <div className="comp-image-editor-shortcuts__group comp-image-editor-shortcuts__group--tools">
            <h3 className="comp-image-editor-shortcuts__heading text-[10px] opacity-50 mb-2">Tools</h3>
            <div className="comp-image-editor-shortcuts__list flex flex-col gap-1">
              {[
                ["A", "Adjustments"],
                ["B", "Brush"],
                ["E", "Eraser"],
                ["U", "Cycle shapes"],
                ["P", "Pen / Bezier"],
                ["G", "Gradient"],
                ["K", "Fill / Bucket"],
                ["N", "Annotate"],
                ["T", "Text"],
                ["S", "Selection"],
                ["J", "AI Generate"],
                ["W", "Skew / Perspective"],
                ["C", "Crop"],
                ["I", "Eyedropper"],
                ["L", "Levels"],
                ["R", "Resize"],
                ["H", "History"],
                ["Esc", "Deselect / Cancel"],
              ].map(([key, label]) => (
                <div key={key} className="comp-image-editor-shortcuts__row flex items-center justify-between gap-2">
                  <span className="comp-image-editor-shortcuts__desc opacity-70">{label}</span>
                  <kbd className="comp-image-editor-shortcuts__key px-1.5 py-0.5 rounded bg-foreground/10 text-[10px]">{key}</kbd>
                </div>
              ))}
            </div>
          </div>

          {/* Actions + Layers */}
          <div className="comp-image-editor-shortcuts__group comp-image-editor-shortcuts__group--actions-layers">
            <h3 className="comp-image-editor-shortcuts__heading text-[10px] opacity-50 mb-2">Actions</h3>
            <div className="comp-image-editor-shortcuts__list flex flex-col gap-1">
              {[
                ["⌘Z", "Undo"],
                ["⌘⇧Z", "Redo"],
                ["⌘S", "Save"],
                ["⌘⇧S", "Save As"],
                ["⌘⇧E", "Export"],
                ["⌘A", "Select All"],
                ["⌘D", "Deselect"],
                ["⌘⇧I", "Invert Selection"],
                ["Del", "Delete Selection"],
              ].map(([key, label]) => (
                <div key={key} className="comp-image-editor-shortcuts__row flex items-center justify-between gap-2">
                  <span className="comp-image-editor-shortcuts__desc opacity-70">{label}</span>
                  <kbd className="comp-image-editor-shortcuts__key px-1.5 py-0.5 rounded bg-foreground/10 text-[10px]">{key}</kbd>
                </div>
              ))}
            </div>

            <h3 className="comp-image-editor-shortcuts__heading text-[10px] opacity-50 mb-2 mt-4">Layers</h3>
            <div className="comp-image-editor-shortcuts__list flex flex-col gap-1">
              {[
                ["⌘⇧N", "New Layer"],
                ["Del", "Delete Layer"],
                ["⌘G", "Group"],
                ["⌘]", "Move Up"],
                ["⌘[", "Move Down"],
              ].map(([key, label]) => (
                <div key={key} className="comp-image-editor-shortcuts__row flex items-center justify-between gap-2">
                  <span className="comp-image-editor-shortcuts__desc opacity-70">{label}</span>
                  <kbd className="comp-image-editor-shortcuts__key px-1.5 py-0.5 rounded bg-foreground/10 text-[10px]">{key}</kbd>
                </div>
              ))}
            </div>
          </div>

          {/* View */}
          <div className="comp-image-editor-shortcuts__group comp-image-editor-shortcuts__group--view">
            <h3 className="comp-image-editor-shortcuts__heading text-[10px] opacity-50 mb-2">View</h3>
            <div className="comp-image-editor-shortcuts__list flex flex-col gap-1">
              {[
                ["⌘0", "Fit to view"],
                ["⌘+", "Zoom in"],
                ["⌘-", "Zoom out"],
              ].map(([key, label]) => (
                <div key={key} className="comp-image-editor-shortcuts__row flex items-center justify-between gap-2">
                  <span className="comp-image-editor-shortcuts__desc opacity-70">{label}</span>
                  <kbd className="comp-image-editor-shortcuts__key px-1.5 py-0.5 rounded bg-foreground/10 text-[10px]">{key}</kbd>
                </div>
              ))}
            </div>
          </div>

          {/* Modifiers */}
          <div className="comp-image-editor-shortcuts__group comp-image-editor-shortcuts__group--modifiers">
            <h3 className="comp-image-editor-shortcuts__heading text-[10px] opacity-50 mb-2">Modifiers</h3>
            <div className="comp-image-editor-shortcuts__list flex flex-col gap-1">
              {[
                ["Shift", "Constrain ratio"],
                ["Alt", "Sample color"],
                ["Space", "Pan canvas"],
                ["[ / ]", "Brush size ±5"],
                ["Enter", "Commit pen path"],
                ["?", "This overlay"],
              ].map(([key, label]) => (
                <div key={key} className="comp-image-editor-shortcuts__row flex items-center justify-between gap-2">
                  <span className="comp-image-editor-shortcuts__desc opacity-70">{label}</span>
                  <kbd className="comp-image-editor-shortcuts__key px-1.5 py-0.5 rounded bg-foreground/10 text-[10px]">{key}</kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
