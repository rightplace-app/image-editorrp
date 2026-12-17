interface HistoryPanelProps {
  historyLength: number;
  historyIndex: number;
  onJump: (index: number) => void;
  getLabel: (index: number) => string;
  getThumbnail: (index: number) => string | null;
}

export function HistoryPanel({
  historyLength,
  historyIndex,
  onJump,
  getLabel,
  getThumbnail,
}: HistoryPanelProps) {
  return (
    <div className="comp-image-editor-history flex flex-col">
      <div className="comp-image-editor-history__list flex-1 overflow-y-auto">
        {Array.from({ length: historyLength }, (_, i) => (
          <button
            key={i}
            onClick={() => onJump(i)}
            className={`comp-image-editor-history__entry ${i === historyIndex ? "comp-image-editor-history__entry--current" : ""} w-full px-3 py-1.5 text-sm text-left flex items-center gap-2 ${
              i === historyIndex
                ? "bg-primary/15 text-primary"
                : "hover:bg-foreground/[0.04]"
            }`}
          >
            {(() => {
              const src = getThumbnail(i);
              return src ? (
                <img src={src} className="comp-image-editor-history__thumb w-10 h-[30px] rounded-sm object-cover border border-border/20 shrink-0" alt="" />
              ) : (
                <div className="comp-image-editor-history__thumb comp-image-editor-history__thumb--empty w-10 h-[30px] rounded-sm bg-foreground/5 shrink-0" />
              );
            })()}
            <span className="comp-image-editor-history__label truncate">{getLabel(i)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
