import { RangeSlider } from "./RangeSlider";

const BUNDLED_FONTS = [
  "Inter",
];

const SYSTEM_FONTS = [
  "sans-serif", "serif", "monospace",
  "Georgia", "Verdana", "Courier New",
  "Arial", "Times New Roman", "Helvetica", "Impact",
];

interface TextPanelProps {
  textInput: string;
  onTextInputChange: (t: string) => void;
  textFont: string;
  onTextFontChange: (f: string) => void;
  textSize: number;
  onTextSizeChange: (s: number) => void;
  textWeight: number;
  onTextWeightChange: (w: number) => void;
  textStyle: "normal" | "italic";
  onTextStyleChange: (s: "normal" | "italic") => void;
  textColor: string;
  onTextColorChange: (c: string) => void;
  textStroke: boolean;
  onTextStrokeToggle: () => void;
  textStrokeColor: string;
  onTextStrokeColorChange: (c: string) => void;
  textStrokeWidth: number;
  onTextStrokeWidthChange: (w: number) => void;
  textShadow: boolean;
  onTextShadowToggle: () => void;
  textShadowX: number;
  onTextShadowXChange: (x: number) => void;
  textShadowY: number;
  onTextShadowYChange: (y: number) => void;
  textShadowBlur: number;
  onTextShadowBlurChange: (b: number) => void;
  textShadowColor: string;
  onTextShadowColorChange: (c: string) => void;
  textAlign: "left" | "center" | "right";
  onTextAlignChange: (a: "left" | "center" | "right") => void;
  textLetterSpacing: number;
  onTextLetterSpacingChange: (s: number) => void;
  textLineHeight: number;
  onTextLineHeightChange: (h: number) => void;
  onAddText: () => void;
}

export function TextPanel({
  textInput,
  onTextInputChange,
  textFont,
  onTextFontChange,
  textSize,
  onTextSizeChange,
  textWeight,
  onTextWeightChange,
  textStyle,
  onTextStyleChange,
  textColor,
  onTextColorChange,
  textStroke,
  onTextStrokeToggle,
  textStrokeColor,
  onTextStrokeColorChange,
  textStrokeWidth,
  onTextStrokeWidthChange,
  textShadow,
  onTextShadowToggle,
  textShadowX,
  onTextShadowXChange,
  textShadowY,
  onTextShadowYChange,
  textShadowBlur,
  onTextShadowBlurChange,
  textShadowColor,
  onTextShadowColorChange,
  textAlign,
  onTextAlignChange,
  textLetterSpacing,
  onTextLetterSpacingChange,
  textLineHeight,
  onTextLineHeightChange,
  onAddText,
}: TextPanelProps) {
  return (
    <div className="comp-image-editor-text flex flex-col gap-3 px-3 py-2">
      {/* Text input */}
      <div className="comp-image-editor-text__field">
        <div className="comp-image-editor-text__label text-[10px] opacity-50 mb-1">Text</div>
        <textarea
          value={textInput}
          onChange={(e) => onTextInputChange(e.target.value)}
          rows={3}
          className="comp-image-editor-text__textarea w-full text-sm bg-foreground/5 rounded px-2 py-1 outline-none border border-border/30 focus:border-primary/50 resize-none"
          placeholder="Enter text..."
        />
      </div>

      {/* Font family */}
      <div className="comp-image-editor-text__field">
        <div className="comp-image-editor-text__label text-[10px] opacity-50 mb-1">Font</div>
        <select
          value={textFont}
          onChange={(e) => onTextFontChange(e.target.value)}
          className="comp-image-editor-text__font-select w-full text-sm bg-foreground/5 rounded px-2 py-1 outline-none border border-border/30"
        >
          <optgroup label="Bundled">
            {BUNDLED_FONTS.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </optgroup>
          <optgroup label="System">
            {SYSTEM_FONTS.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </optgroup>
        </select>
      </div>

      {/* Font size */}
      <RangeSlider label="Size" value={textSize} onChange={onTextSizeChange} min={8} max={200} />

      {/* Weight + Style toggles */}
      <div className="comp-image-editor-text__style-toggles flex gap-1">
        <button
          onClick={() => onTextWeightChange(textWeight === 700 ? 400 : 700)}
          className={`comp-image-editor-text__style-btn comp-image-editor-text__style-btn--bold ${textWeight === 700 ? "comp-image-editor-text__style-btn--active" : ""} flex-1 text-sm py-1 rounded border ${
            textWeight === 700 ? "bg-foreground/10 border-foreground/20 font-bold" : "border-border/30 hover:bg-foreground/[0.04]"
          }`}
        >
          Bold
        </button>
        <button
          onClick={() => onTextStyleChange(textStyle === "italic" ? "normal" : "italic")}
          className={`comp-image-editor-text__style-btn comp-image-editor-text__style-btn--italic ${textStyle === "italic" ? "comp-image-editor-text__style-btn--active" : ""} flex-1 text-sm py-1 rounded border ${
            textStyle === "italic" ? "bg-foreground/10 border-foreground/20 italic" : "border-border/30 hover:bg-foreground/[0.04]"
          }`}
        >
          Italic
        </button>
      </div>

      {/* Color */}
      <div className="comp-image-editor-text__color-row flex items-center gap-2">
        <span className="comp-image-editor-text__label text-[10px] opacity-50">Color</span>
        <input
          type="color"
          value={textColor}
          onChange={(e) => onTextColorChange(e.target.value)}
          className="comp-image-editor-text__color-picker size-5 rounded cursor-pointer border-0 p-0"
        />
      </div>

      {/* Alignment */}
      <div className="comp-image-editor-text__field">
        <div className="comp-image-editor-text__label text-[10px] opacity-50 mb-1">Align</div>
        <div className="comp-image-editor-text__align-options flex gap-1">
          {(["left", "center", "right"] as const).map((a) => (
            <button
              key={a}
              onClick={() => onTextAlignChange(a)}
              className={`comp-image-editor-text__align comp-image-editor-text__align--${a} ${textAlign === a ? "comp-image-editor-text__align--active" : ""} flex-1 text-sm py-1 rounded border capitalize ${
                textAlign === a ? "bg-foreground/10 border-foreground/20" : "border-border/30 hover:bg-foreground/[0.04]"
              }`}
            >
              {a}
            </button>
          ))}
        </div>
      </div>

      {/* Stroke */}
      <div className="comp-image-editor-text__group">
        <label className="comp-image-editor-text__toggle flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={textStroke}
            onChange={onTextStrokeToggle}
            className="comp-image-editor-text__checkbox rounded"
          />
          <span className="comp-image-editor-text__toggle-label opacity-70">Stroke</span>
        </label>
        {textStroke && (
          <div className="comp-image-editor-text__sub-fields mt-2 flex flex-col gap-2 pl-4">
            <div className="comp-image-editor-text__color-row flex items-center gap-2">
              <span className="comp-image-editor-text__label text-[10px] opacity-50">Color</span>
              <input type="color" value={textStrokeColor} onChange={(e) => onTextStrokeColorChange(e.target.value)} className="comp-image-editor-text__color-picker comp-image-editor-text__color-picker--sm size-4 rounded cursor-pointer border-0 p-0" />
            </div>
            <RangeSlider label="Width" value={textStrokeWidth} onChange={onTextStrokeWidthChange} min={0} max={10} />
          </div>
        )}
      </div>

      {/* Shadow */}
      <div className="comp-image-editor-text__group">
        <label className="comp-image-editor-text__toggle flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={textShadow}
            onChange={onTextShadowToggle}
            className="comp-image-editor-text__checkbox rounded"
          />
          <span className="comp-image-editor-text__toggle-label opacity-70">Shadow</span>
        </label>
        {textShadow && (
          <div className="comp-image-editor-text__sub-fields mt-2 flex flex-col gap-2 pl-4">
            <RangeSlider label="Offset X" value={textShadowX} onChange={onTextShadowXChange} min={-20} max={20} />
            <RangeSlider label="Offset Y" value={textShadowY} onChange={onTextShadowYChange} min={-20} max={20} />
            <RangeSlider label="Blur" value={textShadowBlur} onChange={onTextShadowBlurChange} min={0} max={30} />
            <div className="comp-image-editor-text__color-row flex items-center gap-2">
              <span className="comp-image-editor-text__label text-[10px] opacity-50">Color</span>
              <input type="color" value={textShadowColor} onChange={(e) => onTextShadowColorChange(e.target.value)} className="comp-image-editor-text__color-picker comp-image-editor-text__color-picker--sm size-4 rounded cursor-pointer border-0 p-0" />
            </div>
          </div>
        )}
      </div>

      {/* Letter spacing + Line height */}
      <RangeSlider label="Letter Spacing" value={textLetterSpacing} onChange={onTextLetterSpacingChange} min={-5} max={20} />
      <RangeSlider label="Line Height" value={Math.round(textLineHeight * 10)} onChange={(v) => onTextLineHeightChange(v / 10)} min={8} max={30} />

      {/* Add Text button */}
      <button
        onClick={onAddText}
        className="comp-image-editor-text__add-btn w-full text-sm py-1.5 rounded bg-primary text-primary-foreground hover:opacity-90"
      >
        Add Text Layer
      </button>
    </div>
  );
}
