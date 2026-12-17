import { atom } from "jotai";
import type { LayerNode } from "../lib/layerStack.js";

export type ActiveTool =
  | "adjustments"
  | "crop"
  | "resize"
  | "draw"
  | "history"
  | "eyedropper"
  | "rotate"
  | "export"
  | "levels"
  | "curves"
  | "annotate"
  | "text"
  | "select"
  | "skew"
  | "ai"
  | null;

/** Which tool is currently active — shared between editor page and widget. */
export const imageEditorActiveToolAtom = atom<ActiveTool>(null);

/** Sub-tool within the "draw" tool — selects which drawing mode is active. */
export type DrawSubTool =
  | "brush"
  | "eraser"
  | "rectangle"
  | "ellipse"
  | "line"
  | "polygon"
  | "star"
  | "pen"
  | "fill"
  | "gradient";

export const drawSubToolAtom = atom<DrawSubTool>("brush");

/** Sub-tool within the "annotate" tool. */
export type AnnotateSubTool =
  | "arrow"
  | "curved-arrow"
  | "callout"
  | "rect-highlight"
  | "ellipse-highlight"
  | "freehand"
  | "text-label"
  | "numbered-marker"
  | "blur-region"
  | "pixelate-region";

export const annotateSubToolAtom = atom<AnnotateSubTool>("arrow");

/** Sub-tool within the "select" tool. */
export type SelectSubTool =
  | "rectangular"
  | "elliptical"
  | "lasso"
  | "polygonal"
  | "magic-wand";

export const selectSubToolAtom = atom<SelectSubTool>("rectangular");

/** Selection state — boundary points + pixel mask. */
export interface SelectionState {
  path: { x: number; y: number }[];
  mask: Uint8Array | null;
  width: number;
  height: number;
}

export const selectionStateAtom = atom<SelectionState | null>(null);

/** Portal containers registered by the widget panel, keyed by section id. */
export const imageEditorPanelContainersAtom = atom<Map<string, HTMLDivElement>>(
  new Map(),
);

/** Layer nodes for the widget panel to display. Updated by useImageEditor. */
export const imageEditorLayersAtom = atom<LayerNode[]>([]);

/** Active layer ID. Updated by useImageEditor, read by widget. */
export const imageEditorActiveLayerIdAtom = atom<string | null>(null);

/** Whether an AI generation is currently in progress. */
export const aiGeneratingAtom = atom(false);
