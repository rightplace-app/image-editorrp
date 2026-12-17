// applets/image-editor/src/state/atoms.ts
//
// Module-scope jotai atoms persisted via `defineAppletState` (Pattern C).
//
// Two distinct snapshots:
//   - Doc snapshot   — keyed `image-editor:doc:<sessionId>`, per-resource.
//                      Cascade-deletes with the resource.
//                      Atoms: viewport, wpOrigin, activeTool, draw/annotate/select sub-tools.
//   - Prefs snapshot — keyed `image-editor:prefs`, global (no resourceId).
//                      Atoms: brush / shape / annotate / text / select / fill / gradient /
//                      general (showRulers handled separately via `useStatefulId`).
//
// Out-of-snapshot Pattern A keys (still single-value primitives):
//   - `image-editor:<sessionId>:file-path`         (filePath)
//   - `image-editor:prefs:show-rulers`             (showRulers)
//   - `image-editor:section:<id>:open`             (AdjustmentSection collapse)

import { atom } from "jotai";

import type {
  ActiveTool,
  AnnotateSubTool,
  DrawSubTool,
  SelectSubTool,
} from "../stores/imageEditorAtoms.js";

// ── Doc atoms ──────────────────────────────────────────────────────

export interface Viewport {
  zoom: number;
  panX: number;
  panY: number;
}
export const viewportAtom = atom<Viewport>({ zoom: 1, panX: 0, panY: 0 });

export interface WpOrigin {
  resourceId: string;
  attachmentId: number;
}
export const wpOriginAtom = atom<WpOrigin | null>(null);
export interface PendingWpPublish {
  operationId: string;
  renderedRevision: number;
  targetPath: string;
  fileName?: string;
  byteLength?: number;
  resourceId: string;
  attachmentId: number;
  contentDigest?: string;
  artifactId?: string;
}
export const pendingWpPublishAtom = atom<PendingWpPublish | null>(null);

/** Per-resource active tool — replaces the cross-instance global atom of
 *  the same shape in `stores/imageEditorAtoms.ts`. The global atom is
 *  retained as a display-only mirror set by `ImageEditorPage` so the
 *  WidgetPanel keeps reading from one source. */
export const activeToolAtom = atom<ActiveTool>(null);
export const drawSubToolAtom = atom<DrawSubTool>("brush");
export const annotateSubToolAtom = atom<AnnotateSubTool>("arrow");
export const selectSubToolAtom = atom<SelectSubTool>("rectangular");

// ── Prefs atoms ────────────────────────────────────────────────────

export interface BrushPrefs {
  color: string;
  size: number;
}
export const brushPrefsAtom = atom<BrushPrefs>({
  color: "#ffffff",
  size: 8,
});

export interface ShapePrefs {
  fill: boolean;
  fillColor: string;
  stroke: boolean;
  strokeColor: string;
  strokeWidth: number;
  opacity: number;
  rectCornerRadius: number;
  polygonSides: number;
  starPoints: number;
  starInnerRatio: number;
  lineCap: CanvasLineCap;
}
export const shapePrefsAtom = atom<ShapePrefs>({
  fill: true,
  fillColor: "#ffffff",
  stroke: false,
  strokeColor: "#000000",
  strokeWidth: 2,
  opacity: 1,
  rectCornerRadius: 0,
  polygonSides: 6,
  starPoints: 5,
  starInnerRatio: 0.5,
  lineCap: "round",
});

export interface AnnotatePrefs {
  color: string;
  thickness: number;
  opacity: number;
  arrowHeadSize: number;
  blurStrength: number;
  pixelateSize: number;
}
export const annotatePrefsAtom = atom<AnnotatePrefs>({
  color: "#ff3b30",
  thickness: 3,
  opacity: 1,
  arrowHeadSize: 12,
  blurStrength: 10,
  pixelateSize: 8,
});

export interface TextPrefs {
  font: string;
  size: number;
  weight: number;
  style: "normal" | "italic";
  color: string;
  stroke: boolean;
  strokeColor: string;
  strokeWidth: number;
  shadow: boolean;
  shadowX: number;
  shadowY: number;
  shadowBlur: number;
  shadowColor: string;
  align: "left" | "center" | "right";
  letterSpacing: number;
  lineHeight: number;
}
export const textPrefsAtom = atom<TextPrefs>({
  font: "sans-serif",
  size: 32,
  weight: 400,
  style: "normal",
  color: "#ffffff",
  stroke: false,
  strokeColor: "#000000",
  strokeWidth: 2,
  shadow: false,
  shadowX: 2,
  shadowY: 2,
  shadowBlur: 4,
  shadowColor: "#000000",
  align: "left",
  letterSpacing: 0,
  lineHeight: 1.4,
});

export interface SelectPrefs {
  mode: "replace" | "add" | "subtract" | "intersect";
  featherRadius: number;
  wandTolerance: number;
}
export const selectPrefsAtom = atom<SelectPrefs>({
  mode: "replace",
  featherRadius: 0,
  wandTolerance: 32,
});

export interface FillPrefs {
  tolerance: number;
}
export const fillPrefsAtom = atom<FillPrefs>({ tolerance: 32 });

export interface GradientPrefs {
  type: "linear" | "radial";
  startColor: string;
  endColor: string;
}
export const gradientPrefsAtom = atom<GradientPrefs>({
  type: "linear",
  startColor: "#ffffff",
  endColor: "#000000",
});
