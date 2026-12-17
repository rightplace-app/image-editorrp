import { useRef, useState, useCallback, useMemo } from "react";
import { floodFill as scanlineFill, hexToRGBA } from "../lib/floodFill.js";
import { renderTextToCanvas } from "../lib/textRenderer.js";
import type { TextLayerData } from "../lib/layerStack.js";
import {
  applyBrightness,
  applyContrast,
  applySaturate,
  applyGrayscale,
  applyHueRotate,
  applySepia,
  applyInvert,
  applyExposure,
  applyHighlights,
  applyShadows,
  applyTemperature,
  applyTint,
  applyVibrance,
  applySharpen,
  applyBoxBlur,
  applyNoiseReduction,
  applyGrain,
  applyVignette,
  applyFade,
  hasAnyAdjustment,
  applyLevels,
  applyCurvesLUT,
} from "../lib/imageFilters.js";
import { LayerStack, type LayerSnapshot, type BlendMode, type LayerKind } from "../lib/layerStack.js";
import { serializeProject, deserializeProject } from "../lib/rpimgFormat.js";
import { shouldUseDownscaledPreview } from "../lib/renderPreview.js";

// ── Types ───────────────────────────────────────────────────────────

export interface Adjustments {
  // Light
  brightness: number;   // -100..100
  contrast: number;     // -100..100
  highlights: number;   // -100..100
  shadows: number;      // -100..100
  exposure: number;     // -100..100
  // Color
  saturate: number;     // -100..100
  vibrance: number;     // -100..100
  temperature: number;  // -100..100
  tint: number;         // -100..100
  hueRotate: number;    // -180..180
  grayscale: number;    // 0..100
  // Detail
  sharpen: number;      // 0..100
  blur: number;         // 0..100
  boxBlur: number;      // 0..100
  noiseReduction: number; // 0..100
  // Effects
  grain: number;        // 0..100
  vignette: number;     // 0..100
  fade: number;         // 0..100
  sepia: number;        // 0..100
  invert: number;       // 0..100
}

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RenderOptions {
  cropRect?: CropRect | null;
  zoom?: number;
  panX?: number;
  panY?: number;
  previewRotation?: number; // degrees, for live preview only
  levelsConfig?: { blackPoint: number; whitePoint: number; gamma: number; channel: "all" | "r" | "g" | "b" } | null;
  curvesLUT?: { lut: Uint8Array; channel: "all" | "r" | "g" | "b" } | null;
  guides?: { axis: "h" | "v"; position: number }[];
}

export interface HistoryEntry {
  layers: LayerSnapshot[];
  activeLayerId: string | null;
  label: string;
  width: number;
  height: number;
}

export const DEFAULT_ADJUSTMENTS: Adjustments = {
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  exposure: 0,
  saturate: 0,
  vibrance: 0,
  temperature: 0,
  tint: 0,
  hueRotate: 0,
  grayscale: 0,
  sharpen: 0,
  blur: 0,
  boxBlur: 0,
  noiseReduction: 0,
  grain: 0,
  vignette: 0,
  fade: 0,
  sepia: 0,
  invert: 0,
};

// ── Helpers ─────────────────────────────────────────────────────────

/** Apply all adjustments as pixel operations on the display canvas.
 *  CSS `ctx.filter` is unreliable in WKWebView, so everything runs at
 *  the pixel level via getImageData/putImageData.  Only CSS `blur()` is
 *  kept as a draw-time filter (box blur is the pixel alternative). */
function applyAllFilters(
  ctx: CanvasRenderingContext2D,
  adj: Adjustments,
  px: number,
  py: number,
  imgW: number,
  imgH: number,
  dpr: number,
) {
  if (!hasAnyAdjustment(adj)) return;
  const sx = Math.round(px * dpr);
  const sy = Math.round(py * dpr);
  const sw = Math.round(imgW * dpr);
  const sh = Math.round(imgH * dpr);
  if (sw <= 0 || sh <= 0) return;
  const imgData = ctx.getImageData(sx, sy, sw, sh);
  // Formerly CSS-tier (order matches CSS filter spec)
  if (adj.brightness !== 0) applyBrightness(imgData, adj.brightness);
  if (adj.contrast !== 0) applyContrast(imgData, adj.contrast);
  if (adj.saturate !== 0) applySaturate(imgData, adj.saturate);
  if (adj.grayscale !== 0) applyGrayscale(imgData, adj.grayscale);
  if (adj.hueRotate !== 0) applyHueRotate(imgData, adj.hueRotate);
  if (adj.sepia !== 0) applySepia(imgData, adj.sepia);
  if (adj.invert !== 0) applyInvert(imgData, adj.invert);
  // Original pixel-tier
  if (adj.exposure !== 0) applyExposure(imgData, adj.exposure);
  if (adj.highlights !== 0) applyHighlights(imgData, adj.highlights);
  if (adj.shadows !== 0) applyShadows(imgData, adj.shadows);
  if (adj.temperature !== 0) applyTemperature(imgData, adj.temperature);
  if (adj.tint !== 0) applyTint(imgData, adj.tint);
  if (adj.vibrance !== 0) applyVibrance(imgData, adj.vibrance);
  if (adj.noiseReduction !== 0) applyNoiseReduction(imgData, adj.noiseReduction, sw);
  if (adj.sharpen !== 0) applySharpen(imgData, adj.sharpen, sw);
  if (adj.boxBlur !== 0) applyBoxBlur(imgData, adj.boxBlur, sw);
  // CSS blur fallback (only filter still using ctx.filter at draw time)
  if (adj.blur > 0) applyBoxBlur(imgData, adj.blur, sw);
  if (adj.grain !== 0) applyGrain(imgData, adj.grain);
  if (adj.vignette !== 0) applyVignette(imgData, adj.vignette, sw, sh);
  if (adj.fade !== 0) applyFade(imgData, adj.fade);
  ctx.putImageData(imgData, sx, sy);
}

/** Composite a LayerSnapshot array into a temporary canvas (for thumbnails). */
function compositeSnapshots(
  snapshots: LayerSnapshot[],
  width: number,
  height: number,
): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d")!;

  // Gather root-level snapshots (parentId === null)
  const roots = snapshots.filter((s) => s.parentId === null);
  for (const snap of roots) {
    if (!snap.visible) continue;
    if (snap.type === "layer" && snap.imageData) {
      const temp = document.createElement("canvas");
      temp.width = snap.imageData.width;
      temp.height = snap.imageData.height;
      temp.getContext("2d")!.putImageData(snap.imageData, 0, 0);
      ctx.save();
      ctx.globalAlpha = snap.opacity;
      ctx.globalCompositeOperation = snap.blendMode;
      ctx.drawImage(temp, 0, 0);
      ctx.restore();
    } else if (snap.type === "group") {
      // Composite group children in isolation
      const children = snapshots.filter((s) => s.parentId === snap.id);
      if (children.length === 0) continue;
      const groupCanvas = document.createElement("canvas");
      groupCanvas.width = width;
      groupCanvas.height = height;
      const gCtx = groupCanvas.getContext("2d")!;
      for (const child of children) {
        if (!child.visible || child.type !== "layer" || !child.imageData) continue;
        const temp2 = document.createElement("canvas");
        temp2.width = child.imageData.width;
        temp2.height = child.imageData.height;
        temp2.getContext("2d")!.putImageData(child.imageData, 0, 0);
        gCtx.save();
        gCtx.globalAlpha = child.opacity;
        gCtx.globalCompositeOperation = child.blendMode;
        gCtx.drawImage(temp2, 0, 0);
        gCtx.restore();
      }
      ctx.save();
      ctx.globalAlpha = snap.opacity;
      ctx.globalCompositeOperation = snap.blendMode;
      ctx.drawImage(groupCanvas, 0, 0);
      ctx.restore();
    }
  }
  return out;
}

// ── Hook ────────────────────────────────────────────────────────────

export function useImageEditor() {
  const displayRef = useRef<HTMLCanvasElement>(null);
  const layerStackRef = useRef<LayerStack | null>(null);
  const historyRef = useRef<HistoryEntry[]>([]);
  const historyIdxRef = useRef(-1);
  const savedIdxRef = useRef(-1);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const previewScaleRef = useRef(1);

  const [loaded, setLoaded] = useState(false);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [adjustments, _setAdjustments] = useState<Adjustments>(DEFAULT_ADJUSTMENTS);
  const [historyLength, setHistoryLength] = useState(0);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [layerRevision, setLayerRevision] = useState(0);
  const bumpLayerRevision = useCallback(() => setLayerRevision((r) => r + 1), []);
  const thumbnailCacheRef = useRef<Map<number, string>>(new Map());

  // rAF preview refs — adjustments + render options live in refs for
  // the render loop so slider changes bypass React's state->effect chain.
  const adjustmentsRef = useRef<Adjustments>(DEFAULT_ADJUSTMENTS);
  const renderOptsRef = useRef<RenderOptions>({});
  const rafIdRef = useRef(0);

  // ── Filtered content cache ──────────────────────────────────────
  // Caches the composited + filtered image at native resolution so
  // pan/zoom only does a single drawImage (no recomposite/refilter).
  const contentCacheRef = useRef<HTMLCanvasElement | null>(null);
  const contentCacheDirtyRef = useRef(true);

  const invalidateContentCache = useCallback(() => {
    contentCacheDirtyRef.current = true;
  }, []);

  // ── Internal ────────────────────────────────────────────────────

  const syncFlags = useCallback(() => {
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
    setIsDirty(historyIdxRef.current !== savedIdxRef.current);
    setHistoryLength(historyRef.current.length);
    setHistoryIndex(historyIdxRef.current);
  }, []);

  const updatePreview = useCallback(() => {
    invalidateContentCache();
    const stack = layerStackRef.current;
    if (!stack) return;
    const w = stack.composite();
    const pixels = w.width * w.height;
    if (pixels <= 4_000_000) { // 4MP — no preview needed
      previewRef.current = null;
      previewScaleRef.current = 1;
      return;
    }
    const scale = pixels > 16_000_000 ? 0.25 : 0.5;
    const preview = document.createElement("canvas");
    preview.width = Math.round(w.width * scale);
    preview.height = Math.round(w.height * scale);
    const ctx = preview.getContext("2d")!;
    ctx.drawImage(w, 0, 0, preview.width, preview.height);
    previewRef.current = preview;
    previewScaleRef.current = scale;
  }, []);

  const snapshot = useCallback((label: string) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const layers = stack.takeSnapshot();
    historyRef.current.splice(historyIdxRef.current + 1);
    // Clear invalidated thumbnail cache entries
    const cacheMap = thumbnailCacheRef.current;
    for (const key of cacheMap.keys()) {
      if (key > historyIdxRef.current) cacheMap.delete(key);
    }
    historyRef.current.push({
      layers,
      activeLayerId: stack.activeLayerId,
      label,
      width: stack.width,
      height: stack.height,
    });
    historyIdxRef.current = historyRef.current.length - 1;
    if (historyRef.current.length > 30) {
      historyRef.current.shift();
      historyIdxRef.current--;
      // Shift thumbnail cache keys down by 1
      const shifted = new Map<number, string>();
      for (const [k, v] of cacheMap) {
        if (k > 0) shifted.set(k - 1, v);
      }
      thumbnailCacheRef.current = shifted;
    }
    setDims({ w: stack.width, h: stack.height });
    updatePreview();
    syncFlags();
  }, [syncFlags, updatePreview]);

  const restoreIdx = useCallback(
    (idx: number) => {
      const entry = historyRef.current[idx];
      if (!entry) return;
      const stack = layerStackRef.current;
      if (!stack) return;
      stack.restoreSnapshot(entry.layers, entry.activeLayerId);
      stack.setDimensions(entry.width, entry.height);
      historyIdxRef.current = idx;
      setDims({ w: entry.width, h: entry.height });
      updatePreview();
      syncFlags();
    },
    [syncFlags, updatePreview],
  );

  // ── rAF Render Loop ─────────────────────────────────────────────

  const renderFrame = useCallback(() => {
    const stack = layerStackRef.current;
    const d = displayRef.current;
    if (!stack || !d) return;
    const p = d.parentElement;
    if (!p) return;

    const dpr = window.devicePixelRatio || 1;
    const cw = p.clientWidth;
    const ch = p.clientHeight;
    if (!cw || !ch) return;

    d.width = Math.round(cw * dpr);
    d.height = Math.round(ch * dpr);
    d.style.width = `${cw}px`;
    d.style.height = `${ch}px`;

    const opts = renderOptsRef.current;
    const adj = adjustmentsRef.current;

    // If layer stack is dirty, the composite will be rebuilt — invalidate caches
    // so renderFrame uses the fresh composite instead of a stale preview.
    if (stack.dirty) {
      contentCacheDirtyRef.current = true;
      previewRef.current = null;
    }
    const hasFilters = hasAnyAdjustment(adj);
    const hasLevels = !!opts.levelsConfig;
    const hasCurves = !!opts.curvesLUT;
    const hasAnyLayerEffect = hasFilters || hasLevels || hasCurves;
    // Apply adjustments, levels, and curves to only the active layer during compositing
    const activeLayerId = stack.activeLayerId;
    const layerFilter = hasAnyLayerEffect && activeLayerId
      ? {
          layerId: activeLayerId,
          fn: (fctx: CanvasRenderingContext2D, w: number, h: number) => {
            if (hasFilters) {
              applyAllFilters(fctx, adj, 0, 0, w, h, 1);
            }
            if (opts.levelsConfig) {
              const { blackPoint, whitePoint, gamma, channel } = opts.levelsConfig;
              if (w > 0 && h > 0) {
                const imgData = fctx.getImageData(0, 0, w, h);
                applyLevels(imgData, blackPoint, whitePoint, gamma, channel);
                fctx.putImageData(imgData, 0, 0);
              }
            }
            if (opts.curvesLUT) {
              const { lut, channel } = opts.curvesLUT;
              if (w > 0 && h > 0) {
                const imgData = fctx.getImageData(0, 0, w, h);
                applyCurvesLUT(imgData, lut, channel);
                fctx.putImageData(imgData, 0, 0);
              }
            }
          },
        }
      : undefined;
    const composite = stack.composite(layerFilter);
    const fitZoom = Math.min(cw / composite.width, ch / composite.height, 1);
    const zoom = opts.zoom ?? fitZoom;
    const imgW = composite.width * zoom;
    const imgH = composite.height * zoom;
    const px = opts.panX ?? (cw - imgW) / 2;
    const py = opts.panY ?? (ch - imgH) / 2;

    // ── Content cache ──────────────────────────────────────────────
    // All per-layer effects (adjustments, levels, curves) are now applied
    // inside composite() via layerFilter, so no global cache is needed.
    contentCacheRef.current = null;

    // ── Draw to display canvas ────────────────────────────────────
    const ctx = d.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cw, ch);

    // ── Viewport culling ──────────────────────────────────────────
    // Calculate visible image rect in source pixel coordinates.
    // When zoomed in, only the visible slice is drawn — not the
    // entire (potentially 50,000px) scaled image.
    const drawSource = contentCacheRef.current ?? (
      shouldUseDownscaledPreview({
        hasPreview: !!previewRef.current,
        hasLayerEffect: hasAnyLayerEffect,
        scaledImageWidth: zoom * composite.width,
        viewportWidth: cw,
      })
        ? previewRef.current!
        : composite
    );
    const srcW = drawSource.width;
    const srcH = drawSource.height;
    // scaleX/Y handle the case where drawSource is a downscaled preview
    const scaleX = srcW / composite.width;
    const scaleY = srcH / composite.height;

    // Visible region in image-pixel coords (clamped to image bounds)
    const vx0 = Math.max(0, Math.floor((-px / zoom) * scaleX));
    const vy0 = Math.max(0, Math.floor((-py / zoom) * scaleY));
    const vx1 = Math.min(srcW, Math.ceil(((cw - px) / zoom) * scaleX));
    const vy1 = Math.min(srcH, Math.ceil(((ch - py) / zoom) * scaleY));
    const vw = vx1 - vx0;
    const vh = vy1 - vy0;

    // Destination rect on display canvas
    const dx = px + (vx0 / scaleX) * zoom;
    const dy = py + (vy0 / scaleY) * zoom;
    const dw = (vw / scaleX) * zoom;
    const dh = (vh / scaleY) * zoom;

    // Checkerboard behind image area for transparency (viewport-culled)
    {
      const cbSize = 8;
      // Clamp checkerboard region to visible viewport
      const cbLeft = Math.max(px, 0);
      const cbTop = Math.max(py, 0);
      const cbRight = Math.min(px + imgW, cw);
      const cbBottom = Math.min(py + imgH, ch);
      if (cbRight > cbLeft && cbBottom > cbTop) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(cbLeft, cbTop, cbRight - cbLeft, cbBottom - cbTop);
        ctx.clip();
        // Align checkerboard to image origin so pattern stays stable during pan
        const cbStartX = Math.floor((cbLeft - px) / cbSize) * cbSize;
        const cbStartY = Math.floor((cbTop - py) / cbSize) * cbSize;
        for (let cy2 = cbStartY; cy2 < cbBottom - py; cy2 += cbSize) {
          for (let cx2 = cbStartX; cx2 < cbRight - px; cx2 += cbSize) {
            const light =
              (Math.floor(cx2 / cbSize) + Math.floor(cy2 / cbSize)) % 2 === 0;
            ctx.fillStyle = light
              ? "rgba(128,128,128,0.12)"
              : "rgba(128,128,128,0.04)";
            ctx.fillRect(px + cx2, py + cy2, cbSize, cbSize);
          }
        }
        ctx.restore();
      }
    }

    // Rotation preview (non-destructive)
    const rotation = opts.previewRotation ?? 0;
    if (rotation !== 0) {
      const rad = (rotation * Math.PI) / 180;
      const cx = px + imgW / 2;
      const cy = py + imgH / 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rad);
      ctx.translate(-cx, -cy);
    }

    // Draw only the visible slice of the source image
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (vw > 0 && vh > 0) {
      ctx.drawImage(drawSource, vx0, vy0, vw, vh, dx, dy, dw, dh);
    }

    if (rotation !== 0) {
      ctx.restore();
    }

    // Pixel grid at high zoom (>800%)
    if (zoom > 8) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.15)";
      ctx.lineWidth = 0.5;

      // Only draw lines within the visible viewport for performance
      const startX = Math.max(0, Math.floor(-px / zoom));
      const endX = Math.min(composite.width, Math.ceil((cw - px) / zoom));
      const startY = Math.max(0, Math.floor(-py / zoom));
      const endY = Math.min(composite.height, Math.ceil((ch - py) / zoom));

      // Vertical lines
      for (let x = startX; x <= endX; x++) {
        const sx = px + x * zoom;
        ctx.beginPath();
        ctx.moveTo(sx, Math.max(py, 0));
        ctx.lineTo(sx, Math.min(py + imgH, ch));
        ctx.stroke();
      }
      // Horizontal lines
      for (let y = startY; y <= endY; y++) {
        const sy = py + y * zoom;
        ctx.beginPath();
        ctx.moveTo(Math.max(px, 0), sy);
        ctx.lineTo(Math.min(px + imgW, cw), sy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Guide lines
    if (opts.guides?.length) {
      ctx.save();
      ctx.strokeStyle = "rgba(0, 180, 255, 0.7)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      for (const g of opts.guides) {
        if (g.axis === "v") {
          const sx = px + g.position * zoom;
          ctx.beginPath();
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, ch);
          ctx.stroke();
        } else {
          const sy = py + g.position * zoom;
          ctx.beginPath();
          ctx.moveTo(0, sy);
          ctx.lineTo(cw, sy);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Crop overlay — the crop rect may extend outside the image when the user
    // drags from outside; clamp the darkened region to the image area.
    const cropRect = opts.cropRect;
    if (cropRect && cropRect.w > 0 && cropRect.h > 0) {
      const cx = px + cropRect.x * zoom;
      const cy = py + cropRect.y * zoom;
      const crw = cropRect.w * zoom;
      const crh = cropRect.h * zoom;

      // Visible (clamped) crop area within the image
      const vx0 = Math.max(0, cropRect.x);
      const vy0 = Math.max(0, cropRect.y);
      const vx1 = Math.min(composite.width, cropRect.x + cropRect.w);
      const vy1 = Math.min(composite.height, cropRect.y + cropRect.h);

      ctx.fillStyle = "rgba(0,0,0,0.5)";
      if (vx1 > vx0 && vy1 > vy0) {
        // Dark regions around the clamped crop area
        const vcx = px + vx0 * zoom;
        const vcy = py + vy0 * zoom;
        const vcw = (vx1 - vx0) * zoom;
        const vch = (vy1 - vy0) * zoom;
        ctx.fillRect(px, py, imgW, vy0 * zoom);                    // top
        ctx.fillRect(px, vcy + vch, imgW, imgH - vy1 * zoom);      // bottom
        ctx.fillRect(px, vcy, vx0 * zoom, vch);                     // left
        ctx.fillRect(vcx + vcw, vcy, imgW - vx1 * zoom, vch);      // right
      } else {
        // Crop rect is entirely outside the image — darken everything
        ctx.fillRect(px, py, imgW, imgH);
      }

      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(cx, cy, crw, crh);
      ctx.setLineDash([]);

      const hs = 5;
      ctx.fillStyle = "white";
      for (const [hx, hy] of [
        [cx, cy],
        [cx + crw, cy],
        [cx, cy + crh],
        [cx + crw, cy + crh],
      ]) {
        ctx.beginPath();
        ctx.arc(hx, hy, hs, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, []); // stable — reads from refs

  const scheduleRender = useCallback(() => {
    if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = 0;
      renderFrame();
    });
  }, [renderFrame]);

  // ── Public setters that trigger rAF ────────────────────────────

  const setAdjustments = useCallback(
    (a: Adjustments) => {
      adjustmentsRef.current = a;
      _setAdjustments(a);
      invalidateContentCache();
      scheduleRender();
    },
    [scheduleRender, invalidateContentCache],
  );

  const setRenderOpts = useCallback(
    (opts: RenderOptions) => {
      const prev = renderOptsRef.current;
      // Invalidate content cache if content-affecting options changed
      if (prev.levelsConfig !== opts.levelsConfig ||
          prev.curvesLUT !== opts.curvesLUT ||
          prev.previewRotation !== opts.previewRotation) {
        invalidateContentCache();
      }
      renderOptsRef.current = opts;
      scheduleRender();
    },
    [scheduleRender, invalidateContentCache],
  );

  /** Update a single adjustment key — reads current values from the ref
   *  so rapid slider changes never use stale React state. */
  const updateAdjustment = useCallback(
    (key: keyof Adjustments, value: number) => {
      const next = { ...adjustmentsRef.current, [key]: value };
      adjustmentsRef.current = next;
      _setAdjustments(next);
      invalidateContentCache();
      scheduleRender();
    },
    [scheduleRender],
  );

  // ── Load ────────────────────────────────────────────────────────

  const load = useCallback(
    async (src: string) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = src;
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error("Failed to load image"));
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d")!.drawImage(img, 0, 0);
      layerStackRef.current = LayerStack.fromCanvas(canvas);
      historyRef.current = [];
      historyIdxRef.current = -1;
      snapshot("Original");
      updatePreview();
      savedIdxRef.current = historyIdxRef.current;
      setIsDirty(false);
      setAdjustments(DEFAULT_ADJUSTMENTS);
      setLoaded(true);
    },
    [snapshot, updatePreview, setAdjustments],
  );

  // ── Transforms ──────────────────────────────────────────────────

  const transformWith = useCallback(
    (fn: (src: HTMLCanvasElement) => HTMLCanvasElement, label: string) => {
      const stack = layerStackRef.current;
      if (!stack) return;
      const layer = stack.getActiveLayer();
      if (!layer) return;
      const result = fn(layer.canvas);
      layer.canvas.width = result.width;
      layer.canvas.height = result.height;
      layer.canvas.getContext("2d")!.drawImage(result, 0, 0);
      stack.markDirty();
      scheduleRender();
      snapshot(label);
    },
    [snapshot, scheduleRender],
  );

  /** Transform ALL layers and update stack + dims (for rotate/flip). */
  const transformAllWith = useCallback(
    (fn: (src: HTMLCanvasElement) => HTMLCanvasElement, label: string) => {
      const stack = layerStackRef.current;
      if (!stack) return;
      stack.transformAll(fn);
      setDims({ w: stack.width, h: stack.height });
      scheduleRender();
      snapshot(label);
    },
    [snapshot, scheduleRender],
  );

  // ── Transform preview (non-destructive) ────────────────────────
  const previewBackupRef = useRef<{ layers: { id: string; canvas: HTMLCanvasElement }[]; w: number; h: number } | null>(null);

  const previewTransform = useCallback(
    (fn: (src: HTMLCanvasElement) => HTMLCanvasElement) => {
      const stack = layerStackRef.current;
      if (!stack) return;
      // Save backup of ALL layers on first preview call
      if (!previewBackupRef.current) {
        const backups: { id: string; canvas: HTMLCanvasElement }[] = [];
        for (const node of stack.nodes) {
          if (node.type !== "layer") continue;
          const backup = document.createElement("canvas");
          backup.width = node.canvas.width;
          backup.height = node.canvas.height;
          backup.getContext("2d")!.drawImage(node.canvas, 0, 0);
          backups.push({ id: node.id, canvas: backup });
        }
        previewBackupRef.current = { layers: backups, w: stack.width, h: stack.height };
      }
      // Restore all layers from backup before applying new preview
      const { layers: backups, w, h } = previewBackupRef.current;
      for (const b of backups) {
        const node = stack.nodes.find((n) => n.id === b.id);
        if (!node || node.type !== "layer") continue;
        node.canvas.width = b.canvas.width;
        node.canvas.height = b.canvas.height;
        node.canvas.getContext("2d")!.drawImage(b.canvas, 0, 0);
      }
      // Restore stack dimensions before transform so transformAll starts from original size
      stack.setDimensions(w, h);
      // Apply preview transform to ALL layers
      stack.transformAll(fn);
      previewRef.current = null;
      setDims({ w: stack.width, h: stack.height });
      invalidateContentCache();
      scheduleRender();
    },
    [scheduleRender, invalidateContentCache],
  );

  const clearPreview = useCallback(() => {
    const stack = layerStackRef.current;
    if (!stack || !previewBackupRef.current) return;
    const { layers: backups, w, h } = previewBackupRef.current;
    // Restore all layers from backup
    for (const b of backups) {
      const node = stack.nodes.find((n) => n.id === b.id);
      if (!node || node.type !== "layer") continue;
      node.canvas.width = b.canvas.width;
      node.canvas.height = b.canvas.height;
      node.canvas.getContext("2d")!.drawImage(b.canvas, 0, 0);
    }
    stack.setDimensions(w, h);
    previewBackupRef.current = null;
    setDims({ w, h });
    stack.markDirty();
    scheduleRender();
  }, [scheduleRender]);

  const commitPreview = useCallback(
    (label: string) => {
      previewBackupRef.current = null;
      snapshot(label);
    },
    [snapshot],
  );

  const rotateCW = useCallback(
    () =>
      transformAllWith((src) => {
        const t = document.createElement("canvas");
        t.width = src.height;
        t.height = src.width;
        const ctx = t.getContext("2d")!;
        ctx.translate(t.width, 0);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(src, 0, 0);
        return t;
      }, "Rotate 90\u00B0 CW"),
    [transformAllWith],
  );

  const rotateCCW = useCallback(
    () =>
      transformAllWith((src) => {
        const t = document.createElement("canvas");
        t.width = src.height;
        t.height = src.width;
        const ctx = t.getContext("2d")!;
        ctx.translate(0, t.height);
        ctx.rotate(-Math.PI / 2);
        ctx.drawImage(src, 0, 0);
        return t;
      }, "Rotate 90\u00B0 CCW"),
    [transformAllWith],
  );

  const flipH = useCallback(
    () =>
      transformAllWith((src) => {
        const t = document.createElement("canvas");
        t.width = src.width;
        t.height = src.height;
        const ctx = t.getContext("2d")!;
        ctx.translate(t.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(src, 0, 0);
        return t;
      }, "Flip Horizontal"),
    [transformAllWith],
  );

  const flipV = useCallback(
    () =>
      transformAllWith((src) => {
        const t = document.createElement("canvas");
        t.width = src.width;
        t.height = src.height;
        const ctx = t.getContext("2d")!;
        ctx.translate(0, t.height);
        ctx.scale(1, -1);
        ctx.drawImage(src, 0, 0);
        return t;
      }, "Flip Vertical"),
    [transformAllWith],
  );

  // ── Free Rotate ────────────────────────────────────────────────

  const freeRotate = useCallback((angleDeg: number) => {
    if (angleDeg === 0) return;
    transformAllWith((src) => {
      const rad = (angleDeg * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const newW = Math.ceil(src.width * cos + src.height * sin);
      const newH = Math.ceil(src.width * sin + src.height * cos);
      const t = document.createElement("canvas");
      t.width = newW;
      t.height = newH;
      const ctx = t.getContext("2d")!;
      ctx.translate(newW / 2, newH / 2);
      ctx.rotate(rad);
      ctx.drawImage(src, -src.width / 2, -src.height / 2);
      return t;
    }, `Rotate ${angleDeg.toFixed(1)}\u00B0`);
  }, [transformAllWith]);

  // ── Skew / Perspective ──────────────────────────────────────────

  const applySkew = useCallback((shearX: number, shearY: number) => {
    if (shearX === 0 && shearY === 0) return;
    transformAllWith((src) => {
      const absX = Math.abs(shearX) * src.height;
      const absY = Math.abs(shearY) * src.width;
      const outW = Math.ceil(src.width + absX);
      const outH = Math.ceil(src.height + absY);
      const offsetX = shearX < 0 ? absX : 0;
      const offsetY = shearY < 0 ? absY : 0;
      const out = document.createElement("canvas");
      out.width = outW;
      out.height = outH;
      const ctx = out.getContext("2d")!;
      ctx.setTransform(1, shearY, shearX, 1, offsetX, offsetY);
      ctx.drawImage(src, 0, 0);
      return out;
    }, `Skew (${(shearX * 100).toFixed(0)}%, ${(shearY * 100).toFixed(0)}%)`);
  }, [transformAllWith]);

  // ── Adjustments ─────────────────────────────────────────────────

  const applyAdjustments = useCallback(() => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const layer = stack.getActiveLayer();
    if (!layer) return;
    const adj = adjustmentsRef.current;
    if (!hasAnyAdjustment(adj)) return;
    const c = layer.canvas;
    const ctx = c.getContext("2d")!;
    const imgData = ctx.getImageData(0, 0, c.width, c.height);
    if (adj.brightness !== 0) applyBrightness(imgData, adj.brightness);
    if (adj.contrast !== 0) applyContrast(imgData, adj.contrast);
    if (adj.saturate !== 0) applySaturate(imgData, adj.saturate);
    if (adj.grayscale !== 0) applyGrayscale(imgData, adj.grayscale);
    if (adj.hueRotate !== 0) applyHueRotate(imgData, adj.hueRotate);
    if (adj.sepia !== 0) applySepia(imgData, adj.sepia);
    if (adj.invert !== 0) applyInvert(imgData, adj.invert);
    if (adj.exposure !== 0) applyExposure(imgData, adj.exposure);
    if (adj.highlights !== 0) applyHighlights(imgData, adj.highlights);
    if (adj.shadows !== 0) applyShadows(imgData, adj.shadows);
    if (adj.temperature !== 0) applyTemperature(imgData, adj.temperature);
    if (adj.tint !== 0) applyTint(imgData, adj.tint);
    if (adj.vibrance !== 0) applyVibrance(imgData, adj.vibrance);
    if (adj.noiseReduction !== 0) applyNoiseReduction(imgData, adj.noiseReduction, c.width);
    if (adj.sharpen !== 0) applySharpen(imgData, adj.sharpen, c.width);
    if (adj.boxBlur !== 0) applyBoxBlur(imgData, adj.boxBlur, c.width);
    if (adj.blur > 0) applyBoxBlur(imgData, adj.blur, c.width);
    if (adj.grain !== 0) applyGrain(imgData, adj.grain);
    if (adj.vignette !== 0) applyVignette(imgData, adj.vignette, c.width, c.height);
    if (adj.fade !== 0) applyFade(imgData, adj.fade);
    ctx.putImageData(imgData, 0, 0);
    stack.markDirty();
    setAdjustments(DEFAULT_ADJUSTMENTS);
    const parts: string[] = [];
    for (const [key, val] of Object.entries(adj)) {
      if (val !== 0 && parts.length < 3) {
        const sign = val > 0 ? "+" : "";
        const name = key.charAt(0).toUpperCase() + key.slice(1);
        parts.push(`${name} ${sign}${val}`);
      }
    }
    const label = parts.length > 0 ? parts.join(", ") : "Adjustments";
    snapshot(label);
  }, [snapshot, setAdjustments]);

  const resetAdjustments = useCallback(() => {
    setAdjustments(DEFAULT_ADJUSTMENTS);
  }, [setAdjustments]);

  // ── Resize ──────────────────────────────────────────────────────

  const resize = useCallback(
    (newW: number, newH: number) => {
      const stack = layerStackRef.current;
      if (!stack || newW <= 0 || newH <= 0) return;
      stack.resizeAll(newW, newH);
      setAdjustments(DEFAULT_ADJUSTMENTS);
      snapshot(`Resize ${newW}\u00D7${newH}`);
      scheduleRender();
    },
    [snapshot, setAdjustments, scheduleRender],
  );

  // ── Draw ────────────────────────────────────────────────────────

  const drawStateRef = useRef<{ lastX: number; lastY: number } | null>(null);

  const drawStart = useCallback(
    (x: number, y: number, color: string, size: number) => {
      const stack = layerStackRef.current;
      if (!stack) return;
      const layer = stack.getActiveLayer();
      if (!layer || layer.locked) return;
      // Invalidate stale preview so renderFrame uses the live composite during drawing
      previewRef.current = null;
      invalidateContentCache();
      const ctx = layer.canvas.getContext("2d")!;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, size / 2, 0, Math.PI * 2);
      ctx.fill();
      stack.markDirty();
      drawStateRef.current = { lastX: x, lastY: y };
    },
    [invalidateContentCache],
  );

  const drawTo = useCallback(
    (x: number, y: number, color: string, size: number) => {
      const stack = layerStackRef.current;
      const ds = drawStateRef.current;
      if (!stack || !ds) return;
      const layer = stack.getActiveLayer();
      if (!layer || layer.locked) return;
      const ctx = layer.canvas.getContext("2d")!;
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(ds.lastX, ds.lastY);
      ctx.lineTo(x, y);
      ctx.stroke();
      stack.markDirty();
      ds.lastX = x;
      ds.lastY = y;
    },
    [],
  );

  const drawEnd = useCallback((label?: string) => {
    drawStateRef.current = null;
    snapshot(label ?? "Brush");
  }, [snapshot]);

  // ── Eraser ──────────────────────────────────────────────────────

  const eraseStart = useCallback(
    (x: number, y: number, size: number) => {
      const stack = layerStackRef.current;
      if (!stack) return;
      const layer = stack.getActiveLayer();
      if (!layer || layer.locked) return;
      previewRef.current = null;
      invalidateContentCache();
      const ctx = layer.canvas.getContext("2d")!;
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,1)";
      ctx.beginPath();
      ctx.arc(x, y, size / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      stack.markDirty();
      drawStateRef.current = { lastX: x, lastY: y };
    },
    [invalidateContentCache],
  );

  const eraseTo = useCallback(
    (x: number, y: number, size: number) => {
      const stack = layerStackRef.current;
      const ds = drawStateRef.current;
      if (!stack || !ds) return;
      const layer = stack.getActiveLayer();
      if (!layer || layer.locked) return;
      const ctx = layer.canvas.getContext("2d")!;
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
      ctx.lineWidth = size;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(ds.lastX, ds.lastY);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.restore();
      stack.markDirty();
      ds.lastX = x;
      ds.lastY = y;
    },
    [],
  );

  const eraseEnd = useCallback(() => {
    if (!drawStateRef.current) return;
    drawStateRef.current = null;
    snapshot("Erase");
  }, [snapshot]);

  // ── Flood Fill ──────────────────────────────────────────────────

  const doFloodFill = useCallback(
    (x: number, y: number, color: string, tolerance: number) => {
      const stack = layerStackRef.current;
      if (!stack) return;
      const layer = stack.getActiveLayer();
      if (!layer || layer.locked) return;
      const ctx = layer.canvas.getContext("2d")!;
      const imgData = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
      const rgba = hexToRGBA(color);
      scanlineFill(imgData, x, y, rgba, tolerance);
      ctx.putImageData(imgData, 0, 0);
      stack.markDirty();
      snapshot("Fill");
    },
    [snapshot],
  );

  // ── Sample Color ────────────────────────────────────────────────

  const sampleColor = useCallback((x: number, y: number): string => {
    const stack = layerStackRef.current;
    if (!stack) return "#000000";
    const w = stack.composite();
    const ctx = w.getContext("2d")!;
    const px = Math.max(0, Math.min(Math.round(x), w.width - 1));
    const py = Math.max(0, Math.min(Math.round(y), w.height - 1));
    const pixel = ctx.getImageData(px, py, 1, 1).data;
    return "#" + [pixel[0], pixel[1], pixel[2]].map(c => c.toString(16).padStart(2, "0")).join("");
  }, []);

  // ── Crop ────────────────────────────────────────────────────────

  const applyCrop = useCallback(
    (rect: CropRect) => {
      const stack = layerStackRef.current;
      if (!stack || rect.w <= 0 || rect.h <= 0) return;
      // Clamp the crop rect to the image bounds — the rect may extend outside
      // when the user drags from outside the image area
      const x0 = Math.max(0, Math.round(rect.x));
      const y0 = Math.max(0, Math.round(rect.y));
      const x1 = Math.min(stack.width, Math.round(rect.x + rect.w));
      const y1 = Math.min(stack.height, Math.round(rect.y + rect.h));
      const rw = x1 - x0;
      const rh = y1 - y0;
      if (rw <= 0 || rh <= 0) return;
      stack.cropAll(x0, y0, rw, rh);
      setAdjustments(DEFAULT_ADJUSTMENTS);
      snapshot(`Crop ${rw}\u00D7${rh}`);
    },
    [snapshot, setAdjustments],
  );

  // ── History ─────────────────────────────────────────────────────

  const undo = useCallback(() => {
    if (historyIdxRef.current <= 0) return;
    restoreIdx(historyIdxRef.current - 1);
    setAdjustments(DEFAULT_ADJUSTMENTS);
  }, [restoreIdx, setAdjustments]);

  const redo = useCallback(() => {
    if (historyIdxRef.current >= historyRef.current.length - 1) return;
    restoreIdx(historyIdxRef.current + 1);
    setAdjustments(DEFAULT_ADJUSTMENTS);
  }, [restoreIdx, setAdjustments]);

  const jumpToHistory = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= historyRef.current.length) return;
      restoreIdx(idx);
      setAdjustments(DEFAULT_ADJUSTMENTS);
    },
    [restoreIdx, setAdjustments],
  );

  const getHistoryLabel = useCallback((index: number): string => {
    return historyRef.current[index]?.label ?? "Unknown";
  }, []);

  const getHistoryThumbnail = useCallback((index: number): string | null => {
    const cached = thumbnailCacheRef.current.get(index);
    if (cached) return cached;

    const entry = historyRef.current[index];
    if (!entry) return null;

    // Composite the snapshot layers into a temp canvas for thumbnail
    const temp = compositeSnapshots(entry.layers, entry.width, entry.height);

    // Scale down to thumbnail
    const maxW = 60;
    const maxH = 45;
    const scale = Math.min(maxW / entry.width, maxH / entry.height, 1);
    const thumbW = Math.round(entry.width * scale);
    const thumbH = Math.round(entry.height * scale);

    const thumb = document.createElement("canvas");
    thumb.width = thumbW;
    thumb.height = thumbH;
    const ctx = thumb.getContext("2d")!;
    ctx.drawImage(temp, 0, 0, thumbW, thumbH);

    const url = thumb.toDataURL("image/png", 0.5);
    thumbnailCacheRef.current.set(index, url);
    return url;
  }, []);

  // ── Save tracking ──────────────────────────────────────────────

  const markSaved = useCallback((expectedHistoryIndex?: number): boolean => {
    if (expectedHistoryIndex !== undefined && historyIdxRef.current !== expectedHistoryIndex) {
      syncFlags();
      return false;
    }
    savedIdxRef.current = expectedHistoryIndex ?? historyIdxRef.current;
    syncFlags();
    return true;
  }, [syncFlags]);

  // ── Export ────────────────────────────────────────────────────────

  const exportToBlob = useCallback(
    async (format: "png" | "jpeg" | "webp" | "avif" = "png", quality?: number): Promise<Blob | null> => {
      const stack = layerStackRef.current;
      if (!stack) return null;
      const w = stack.composite();
      return new Promise((resolve) => {
        w.toBlob(
          (b) => resolve(b),
          `image/${format}`,
          format !== "png" ? (quality ?? 0.92) : undefined,
        );
      });
    },
    [],
  );

  const exportResized = useCallback(
    async (format: "png" | "jpeg" | "webp" | "avif", quality: number, targetW: number, targetH: number): Promise<Blob | null> => {
      const stack = layerStackRef.current;
      if (!stack) return null;
      const w = stack.composite();
      const t = document.createElement("canvas");
      t.width = targetW;
      t.height = targetH;
      const ctx = t.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(w, 0, 0, targetW, targetH);
      return new Promise((resolve) => {
        t.toBlob(
          (b) => resolve(b),
          `image/${format}`,
          format !== "png" ? quality : undefined,
        );
      });
    },
    [],
  );

  // ── Levels ──────────────────────────────────────────────────────

  const getWorkingImageData = useCallback((): ImageData | null => {
    const stack = layerStackRef.current;
    if (!stack) return null;
    const w = stack.composite();
    return w.getContext("2d")!.getImageData(0, 0, w.width, w.height);
  }, []);

  const applyLevelsCommit = useCallback((blackPoint: number, whitePoint: number, gamma: number, channel: "all" | "r" | "g" | "b") => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const layer = stack.getActiveLayer();
    if (!layer) return;
    const ctx = layer.canvas.getContext("2d")!;
    const imgData = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
    applyLevels(imgData, blackPoint, whitePoint, gamma, channel);
    ctx.putImageData(imgData, 0, 0);
    stack.markDirty();
    snapshot(`Levels (${blackPoint}-${whitePoint}, \u03B3${gamma.toFixed(1)})`);
  }, [snapshot]);

  const applyCurvesCommit = useCallback((lut: Uint8Array, channel: "all" | "r" | "g" | "b") => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const layer = stack.getActiveLayer();
    if (!layer) return;
    const ctx = layer.canvas.getContext("2d")!;
    const imgData = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
    applyCurvesLUT(imgData, lut, channel);
    ctx.putImageData(imgData, 0, 0);
    stack.markDirty();
    snapshot(`Curves (${channel})`);
  }, [snapshot]);

  // ── Layer Operations ──────────────────────────────────────────────

  const addLayer = useCallback((name?: string, kind?: LayerKind) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.addLayer(name, kind);
    snapshot("Add Layer");
    scheduleRender();
  }, [snapshot, scheduleRender]);

  const deleteLayer = useCallback((id: string) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const ok = stack.deleteLayer(id);
    if (ok) {
      snapshot("Delete Layer");
      scheduleRender();
    }
  }, [snapshot, scheduleRender]);

  const duplicateLayer = useCallback((id: string) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const dup = stack.duplicateLayer(id);
    if (dup) {
      snapshot("Duplicate Layer");
      scheduleRender();
    }
  }, [snapshot, scheduleRender]);

  const moveLayer = useCallback((from: number, to: number) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.moveLayer(from, to);
    snapshot("Move Layer");
    scheduleRender();
  }, [snapshot, scheduleRender]);

  const setLayerVisibility = useCallback((id: string, v: boolean) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.setVisibility(id, v);
    bumpLayerRevision();
    scheduleRender();
  }, [scheduleRender, bumpLayerRevision]);

  const setLayerOpacity = useCallback((id: string, o: number) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.setOpacity(id, o);
    bumpLayerRevision();
    scheduleRender();
  }, [scheduleRender, bumpLayerRevision]);

  const setLayerBlendMode = useCallback((id: string, mode: BlendMode) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.setBlendMode(id, mode);
    bumpLayerRevision();
    scheduleRender();
  }, [scheduleRender, bumpLayerRevision]);

  const setLayerName = useCallback((id: string, name: string) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.setName(id, name);
    bumpLayerRevision();
  }, [bumpLayerRevision]);

  const setLayerLocked = useCallback((id: string, locked: boolean) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.setLocked(id, locked);
    bumpLayerRevision();
  }, [bumpLayerRevision]);

  const setActiveLayer = useCallback((id: string) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.activeLayerId = id;
    bumpLayerRevision();
  }, [bumpLayerRevision]);

  const setLayerParent = useCallback((layerId: string, groupId: string | null) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.setParent(layerId, groupId);
    snapshot("Move to Group");
    scheduleRender();
  }, [snapshot, scheduleRender]);

  const setGroupCollapsed = useCallback((id: string, collapsed: boolean) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.setGroupCollapsed(id, collapsed);
    bumpLayerRevision();
  }, [bumpLayerRevision]);

  const addImageLayer = useCallback((source: HTMLCanvasElement | HTMLImageElement, name?: string) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.addImageLayer(source, name);
    snapshot("Add Image Layer");
    scheduleRender();
  }, [snapshot, scheduleRender]);

  const addGroup = useCallback((name?: string) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    stack.addGroup(name);
    snapshot("Add Group");
    scheduleRender();
  }, [snapshot, scheduleRender]);

  // ── Text Layer Operations ─────────────────────────────────────────

  const addTextLayer = useCallback((text: string, textData: TextLayerData) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const layer = stack.addLayer("Text", "text");
    if (layer.type !== "layer") return;
    layer.textData = { ...textData, text };
    // Resize layer canvas to text bounds
    layer.canvas.width = stack.width;
    layer.canvas.height = stack.height;
    renderTextToCanvas(layer.canvas, layer.textData, stack.width, stack.height);
    stack.markDirty();
    snapshot("Add Text");
    scheduleRender();
  }, [snapshot, scheduleRender]);

  const updateTextLayer = useCallback((layerId: string, updates: Partial<TextLayerData>, render = true) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const node = stack.nodes.find((n) => n.id === layerId);
    if (!node || node.type !== "layer" || !node.textData) return;
    node.textData = { ...node.textData, ...updates };
    if (render) {
      renderTextToCanvas(node.canvas, node.textData, stack.width, stack.height);
      stack.markDirty();
      scheduleRender();
    }
  }, [scheduleRender]);

  /** Clear a text layer's canvas (used while editing — the overlay shows it instead). */
  const clearTextLayerCanvas = useCallback((layerId: string) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const node = stack.nodes.find((n) => n.id === layerId);
    if (!node || node.type !== "layer") return;
    const ctx = node.canvas.getContext("2d")!;
    ctx.clearRect(0, 0, node.canvas.width, node.canvas.height);
    stack.markDirty();
    scheduleRender();
  }, [scheduleRender]);

  const commitTextEdit = useCallback((layerId?: string) => {
    if (layerId) {
      const stack = layerStackRef.current;
      if (stack) {
        const node = stack.nodes.find((n) => n.id === layerId);
        if (node && node.type === "layer" && node.textData) {
          renderTextToCanvas(node.canvas, node.textData, stack.width, stack.height);
          stack.markDirty();
          scheduleRender();
        }
      }
    }
    snapshot("Edit Text");
  }, [snapshot, scheduleRender]);

  // ── Selection Operations ─────────────────────────────────────────

  const selectionClipboardRef = useRef<ImageData | null>(null);

  const copySelection = useCallback((mask: Uint8Array, maskW: number, maskH: number) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const layer = stack.getActiveLayer();
    if (!layer) return;
    const ctx = layer.canvas.getContext("2d")!;
    const imgData = ctx.getImageData(0, 0, maskW, maskH);
    const copied = new ImageData(maskW, maskH);
    for (let i = 0; i < maskW * maskH; i++) {
      if (mask[i] > 0) {
        const pi = i * 4;
        copied.data[pi] = imgData.data[pi];
        copied.data[pi + 1] = imgData.data[pi + 1];
        copied.data[pi + 2] = imgData.data[pi + 2];
        copied.data[pi + 3] = imgData.data[pi + 3] * (mask[i] / 255);
      }
    }
    selectionClipboardRef.current = copied;
  }, []);

  const cutSelection = useCallback((mask: Uint8Array, maskW: number, maskH: number) => {
    copySelection(mask, maskW, maskH);
    const stack = layerStackRef.current;
    if (!stack) return;
    const layer = stack.getActiveLayer();
    if (!layer || layer.locked) return;
    const ctx = layer.canvas.getContext("2d")!;
    const imgData = ctx.getImageData(0, 0, maskW, maskH);
    for (let i = 0; i < maskW * maskH; i++) {
      if (mask[i] > 0) {
        const pi = i * 4;
        const factor = 1 - mask[i] / 255;
        imgData.data[pi + 3] = Math.round(imgData.data[pi + 3] * factor);
      }
    }
    ctx.putImageData(imgData, 0, 0);
    stack.markDirty();
    snapshot("Cut Selection");
    scheduleRender();
  }, [copySelection, snapshot, scheduleRender]);

  const deleteSelection = useCallback((mask: Uint8Array, maskW: number, maskH: number) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const layer = stack.getActiveLayer();
    if (!layer || layer.locked) return;
    const ctx = layer.canvas.getContext("2d")!;
    const imgData = ctx.getImageData(0, 0, maskW, maskH);
    for (let i = 0; i < maskW * maskH; i++) {
      if (mask[i] > 0) {
        const pi = i * 4;
        const factor = 1 - mask[i] / 255;
        imgData.data[pi + 3] = Math.round(imgData.data[pi + 3] * factor);
      }
    }
    ctx.putImageData(imgData, 0, 0);
    stack.markDirty();
    snapshot("Delete Selection");
    scheduleRender();
  }, [snapshot, scheduleRender]);

  const fillSelection = useCallback((mask: Uint8Array, maskW: number, maskH: number, color: string) => {
    const stack = layerStackRef.current;
    if (!stack) return;
    const layer = stack.getActiveLayer();
    if (!layer || layer.locked) return;
    const ctx = layer.canvas.getContext("2d")!;
    const imgData = ctx.getImageData(0, 0, maskW, maskH);
    const rgba = hexToRGBA(color);
    for (let i = 0; i < maskW * maskH; i++) {
      if (mask[i] > 0) {
        const pi = i * 4;
        const alpha = mask[i] / 255;
        imgData.data[pi] = Math.round(rgba[0] * alpha + imgData.data[pi] * (1 - alpha));
        imgData.data[pi + 1] = Math.round(rgba[1] * alpha + imgData.data[pi + 1] * (1 - alpha));
        imgData.data[pi + 2] = Math.round(rgba[2] * alpha + imgData.data[pi + 2] * (1 - alpha));
        imgData.data[pi + 3] = Math.min(255, Math.round(imgData.data[pi + 3] + rgba[3] * alpha));
      }
    }
    ctx.putImageData(imgData, 0, 0);
    stack.markDirty();
    snapshot("Fill Selection");
    scheduleRender();
  }, [snapshot, scheduleRender]);

  const pasteSelection = useCallback(() => {
    const stack = layerStackRef.current;
    const clip = selectionClipboardRef.current;
    if (!stack || !clip) return;
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    canvas.getContext("2d")!.putImageData(clip, 0, 0);
    stack.addImageLayer(canvas, "Pasted");
    snapshot("Paste");
    scheduleRender();
  }, [snapshot, scheduleRender]);

  // ── Project Save / Load (.rpimg) ────────────────────────────────

  const saveProjectToBytes = useCallback(async (includeHistory = true): Promise<Uint8Array | null> => {
    const stack = layerStackRef.current;
    if (!stack) return null;
    const history = includeHistory ? historyRef.current : undefined;
    const cursor = includeHistory ? historyIdxRef.current : undefined;
    return serializeProject(stack, history, cursor);
  }, []);

  const loadProjectFromBytes = useCallback(async (data: Uint8Array) => {
    const result = await deserializeProject(data);
    layerStackRef.current = result.stack;
    historyRef.current = [];
    historyIdxRef.current = -1;
    thumbnailCacheRef.current = new Map();

    if (result.history && result.history.length > 0) {
      historyRef.current = result.history;
      historyIdxRef.current = result.historyCursor ?? result.history.length - 1;
    } else {
      snapshot("Loaded project");
    }

    updatePreview();
    savedIdxRef.current = historyIdxRef.current;
    setIsDirty(false);
    _setAdjustments(DEFAULT_ADJUSTMENTS);
    adjustmentsRef.current = DEFAULT_ADJUSTMENTS;
    setDims({ w: result.stack.width, h: result.stack.height });
    setLoaded(true);
    syncFlags();
    scheduleRender();
  }, [snapshot, updatePreview, syncFlags, scheduleRender]);

  // ── Reset (close image) ────────────────────────────────────────
  const reset = useCallback(() => {
    if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = 0;
    layerStackRef.current = null;
    historyRef.current = [];
    historyIdxRef.current = -1;
    savedIdxRef.current = -1;
    previewRef.current = null;
    previewScaleRef.current = 1;
    contentCacheRef.current = null;
    contentCacheDirtyRef.current = true;
    thumbnailCacheRef.current.clear();
    adjustmentsRef.current = DEFAULT_ADJUSTMENTS;
    renderOptsRef.current = {};
    setLoaded(false);
    setDims({ w: 0, h: 0 });
    setCanUndo(false);
    setCanRedo(false);
    setIsDirty(false);
    _setAdjustments(DEFAULT_ADJUSTMENTS);
    setHistoryLength(0);
    setHistoryIndex(-1);
    setLayerRevision(0);
    // Clear the display canvas
    const cv = displayRef.current;
    if (cv) {
      const ctx = cv.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, cv.width, cv.height);
    }
  }, []);

  // ── Derived ─────────────────────────────────────────────────────

  const hasAdj = Object.values(adjustments).some((v) => v !== 0);

  return useMemo(() => ({
    displayRef,
    load,
    scheduleRender,
    setRenderOpts,
    loaded,
    dims,
    rotateCW,
    rotateCCW,
    flipH,
    flipV,
    freeRotate,
    applySkew,
    previewTransform,
    clearPreview,
    commitPreview,
    adjustments,
    setAdjustments,
    updateAdjustment,
    applyAdjustments,
    resetAdjustments,
    hasAdjustments: hasAdj,
    resize,
    drawStart,
    drawTo,
    drawEnd,
    eraseStart,
    eraseTo,
    eraseEnd,
    doFloodFill,
    sampleColor,
    applyCrop,
    exportToBlob,
    exportResized,
    isDirty,
    markSaved,
    undo,
    redo,
    canUndo,
    canRedo,
    historyLength,
    historyIndex,
    jumpToHistory,
    getHistoryLabel,
    getHistoryThumbnail,
    getWorkingImageData,
    applyLevelsCommit,
    applyCurvesCommit,
    // Layer operations
    layerStackRef,
    addLayer,
    deleteLayer,
    duplicateLayer,
    moveLayer,
    setLayerVisibility,
    setLayerOpacity,
    setLayerBlendMode,
    setLayerName,
    setLayerLocked,
    setActiveLayer,
    setLayerParent,
    setGroupCollapsed,
    layerRevision,
    addImageLayer,
    addGroup,
    // Text layer operations
    addTextLayer,
    updateTextLayer,
    clearTextLayerCanvas,
    commitTextEdit,
    // Project save/load
    saveProjectToBytes,
    loadProjectFromBytes,
    // Reset (close image)
    reset,
    // Selection operations
    copySelection,
    cutSelection,
    deleteSelection,
    fillSelection,
    pasteSelection,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [
    loaded, dims, adjustments, hasAdj, isDirty, canUndo, canRedo,
    historyLength, historyIndex, layerRevision,
  ]);
}
