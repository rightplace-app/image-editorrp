import { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Provider, useAtom, useAtomValue, useSetAtom, getDefaultStore, type Atom, type WritableAtom } from "jotai";
import { appletOpenedAs, useAppletUiState, useRefreshOnToolCompleted } from "@rightplace/applet-sdk/v2";
import { pathBasename, pathDirname } from "../lib/path-utils.js";
import {
  describeImageLoadFailure,
  describeOutsideFolder,
  errorText,
  isOutsideFolder,
  loadImageViaBase64,
  type ImageLoadErrorDetails,
} from "../lib/imageLoad.js";
import {
  clearImageSource,
  loadImageSource,
  persistImageSource,
  type PersistedImageSource,
} from "../lib/imageSourcePersistence.js";
import {
  Check,
  ChevronDown,
  Crop,
  Download,
  FileOutput,
  FlipHorizontal,
  FlipVertical,
  FolderOpen,
  Maximize,
  Paintbrush,
  Pencil,
  Pipette,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Scaling,
  SlidersHorizontal,
  Undo2,
  X,
  Clock,
  BarChart3,
  Spline,
  MessageSquare,
  Type,
  BoxSelect,
  Sparkles,
  Loader2,
  Locate,
  Minus,
  Plus,
} from "lucide-react";
import type { BezierAnchor } from "../lib/shapeRenderer.js";
import { Button, LoadingSpinner, Modal, useStatefulId } from "@rightplace/ui";
import { useIsTabActive, useTabId } from "../lib/pane-stubs.js";
import {
  useImageEditor,
  DEFAULT_ADJUSTMENTS,
  type Adjustments,
  type CropRect,
} from "../hooks/useImageEditor.js";
import { imageEditorInfoAtom } from "../stores/stubs.js";
import { rightPanelOpenAtom, metaPageSubTabAtom } from "../stores/stubs.js";
import { imageEditorActiveToolAtom, imageEditorLayersAtom, imageEditorActiveLayerIdAtom, imageEditorPanelContainersAtom, drawSubToolAtom as legacyDrawSubToolAtom, annotateSubToolAtom as legacyAnnotateSubToolAtom, selectSubToolAtom as legacySelectSubToolAtom, selectionStateAtom, type ActiveTool, type DrawSubTool } from "../stores/imageEditorAtoms.js";
import ImageEditorPanel from "../components/ImageEditorPanel.js";
import {
  viewportAtom,
  wpOriginAtom,
  folderOriginAtom,
  activeToolAtom,
  drawSubToolAtom,
  annotateSubToolAtom,
  selectSubToolAtom,
  brushPrefsAtom,
  shapePrefsAtom,
  annotatePrefsAtom,
  textPrefsAtom,
  selectPrefsAtom,
  fillPrefsAtom,
  gradientPrefsAtom,
} from "../state/atoms.js";
import { PaneFooterPortal } from "../lib/PaneFooterPortal.js";
import { RangeSlider } from "../components/RangeSlider";
import { CropPanel } from "../components/CropPanel";
import { ResizePanel } from "../components/ResizePanel";
import { DrawPanel } from "../components/DrawPanel";
import { HistoryPanel } from "../components/HistoryPanel";
import { RotatePanel } from "../components/RotatePanel";
import { ExportPanel } from "../components/ExportPanel";
import { PresetSection, FILTER_PRESETS } from "../components/PresetSection";
import { LevelsPanel } from "../components/LevelsPanel";
import { CurvesPanel } from "../components/CurvesPanel";
import { EyedropperPanel } from "../components/EyedropperPanel";
import { LayerPanel } from "../components/LayerPanel";
import { ShortcutOverlay } from "../components/ShortcutOverlay";
import { BrushCursor } from "../components/BrushCursor";
import { ShapeOverlay } from "../components/ShapeOverlay";
import { PenOverlay } from "../components/PenOverlay";
import { AnnotatePanel } from "../components/AnnotatePanel";
import { TextPanel } from "../components/TextPanel";
import { TextOverlay } from "../components/TextOverlay";
import { SelectPanel } from "../components/SelectPanel";
import { SelectionOverlay } from "../components/SelectionOverlay";
import { SkewPanel } from "../components/SkewPanel";
import AiImagePanel from "../components/AiImagePanel";
import {
  drawRectangle,
  drawEllipse,
  drawLine as drawLineShape,
  drawPolygon,
  drawStar,
  drawBezierPath,
  drawGradient,
  type ShapeStyle,
} from "../lib/shapeRenderer.js";
import type { BlendMode, TextLayerData } from "../lib/layerStack.js";
import { RulersOverlay } from "../components/RulersOverlay";


function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}


function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.byteLength; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

import {
  drawArrow,
  drawCurvedArrow,
  drawCalloutBox,
  drawHighlightRect,
  drawHighlightEllipse,
  drawNumberedMarker,
  drawTextLabel,
} from "../lib/annotationRenderer.js";
import { applyBoxBlur, applyPixelate } from "../lib/imageFilters.js";
import {
  createRectSelection,
  createEllipseSelection,
  createPolygonSelection,
  createMagicWandSelection,
  combineSelections,
  invertSelection,
} from "../lib/selectionEngine.js";

// ── Constants ───────────────────────────────────────────────────────

const IMAGE_EXTS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "svg", "ico",
]);

function isImageFile(path: string): boolean {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTS.has(ext);
}

/** Core refuses the system file picker where the page runs in a web browser. */
function isPickerUnavailable(error: unknown): boolean {
  const record = (error && typeof error === "object" ? error : {}) as Record<string, unknown>;
  const text = `${String(record.code ?? "")} ${errorText(error)}`;
  return /isn['’]t available in the browser|permission_denied/i.test(text);
}

/** The page's own file chooser; resolves null when the user cancels. */
function chooseFileInPage(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    const done = (file: File | null) => {
      input.remove();
      resolve(file);
    };
    input.addEventListener("change", () => done(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

// ── Adjustment Sections ─────────────────────────────────────────────

const ADJUSTMENT_SECTIONS = [
  {
    id: "light",
    label: "Light",
    fields: [
      { key: "brightness", label: "Brightness", min: -100, max: 100 },
      { key: "contrast", label: "Contrast", min: -100, max: 100 },
      { key: "exposure", label: "Exposure", min: -100, max: 100 },
      { key: "highlights", label: "Highlights", min: -100, max: 100 },
      { key: "shadows", label: "Shadows", min: -100, max: 100 },
    ],
  },
  {
    id: "color",
    label: "Color",
    fields: [
      { key: "saturate", label: "Saturation", min: -100, max: 100 },
      { key: "vibrance", label: "Vibrance", min: -100, max: 100 },
      { key: "temperature", label: "Temperature", min: -100, max: 100 },
      { key: "tint", label: "Tint", min: -100, max: 100 },
      { key: "hueRotate", label: "Hue", min: -180, max: 180 },
      { key: "grayscale", label: "Grayscale", min: 0, max: 100 },
    ],
  },
  {
    id: "detail",
    label: "Detail",
    fields: [
      { key: "sharpen", label: "Sharpen", min: 0, max: 100 },
      { key: "blur", label: "Blur", min: 0, max: 100 },
      { key: "boxBlur", label: "Box Blur", min: 0, max: 100 },
      { key: "noiseReduction", label: "Denoise", min: 0, max: 100 },
    ],
  },
  {
    id: "effects",
    label: "Effects",
    fields: [
      { key: "grain", label: "Grain", min: 0, max: 100 },
      { key: "vignette", label: "Vignette", min: 0, max: 100 },
      { key: "fade", label: "Fade", min: 0, max: 100 },
      { key: "sepia", label: "Sepia", min: 0, max: 100 },
      { key: "invert", label: "Invert", min: 0, max: 100 },
    ],
  },
] as const;

// ── Small UI pieces ─────────────────────────────────────────────────

function ToolBtn({
  icon: Icon,
  label,
  onClick,
  disabled,
  active,
  tooltip,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  tooltip?: "right";
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={tooltip ? undefined : label}
      className={`page-image-editor__tool-btn ${active ? "page-image-editor__tool-btn--active" : ""} group relative flex size-7 items-center justify-center rounded-md disabled:opacity-70 ${
        active ? "bg-foreground/10" : "hover:bg-foreground/[0.06]"
      }`}
    >
      <Icon size={15} />
      {tooltip === "right" && (
        <span className="page-image-editor__tool-btn-tooltip pointer-events-none absolute left-full ml-2 hidden whitespace-nowrap rounded bg-popover px-2 py-1 text-[11px] text-popover-foreground shadow-md border border-border group-hover:block z-50">
          {label}
        </span>
      )}
    </button>
  );
}

function Divider() {
  return <div className="page-image-editor__divider page-image-editor__divider--v w-px h-4 bg-border mx-1" />;
}

/** Build a `Dispatch<SetStateAction<O[K]>>`-compatible setter that
 *  patches a single field of an outer atom value. Lets us swap the per-
 *  field `useState`s for an atom-backed snapshot without rewriting every
 *  callsite that uses functional updaters (`setBrushSize(s => s + 1)`). */
function fieldSetter<O, K extends keyof O>(
  setOuter: (updater: (prev: O) => O) => void,
  key: K,
): (action: O[K] | ((prev: O[K]) => O[K])) => void {
  return (action) => {
    setOuter((prev) => {
      const next =
        typeof action === "function"
          ? (action as (prev: O[K]) => O[K])(prev[key])
          : action;
      return { ...prev, [key]: next };
    });
  };
}

function HDivider() {
  return <div className="page-image-editor__divider page-image-editor__divider--h h-px w-4 bg-border my-1 self-center" />;
}

/** Read a module-scope (default-store) atom from inside a scoped jotai
 *  Provider tree. The defineAppletState Provider routes useAtomValue to
 *  its scoped store; this hook bypasses that and subscribes to the
 *  default store so cross-tree mirrors stay in sync. */
function useDefaultAtomValue<T>(target: Atom<T>): T {
  const store = getDefaultStore();
  return useSyncExternalStore(
    useCallback((cb) => store.sub(target, cb), [store, target]),
    () => store.get(target),
  );
}

/** Companion to useDefaultAtomValue — write to a default-store atom from
 *  inside a scoped Provider tree. */
function useDefaultSetAtom<T>(target: WritableAtom<T, [T], unknown>): (v: T) => void {
  const store = getDefaultStore();
  return useCallback((v: T) => { store.set(target, v); }, [store, target]);
}

// ── Accordion Section ───────────────────────────────────────────────

function AdjustmentSection({
  label,
  id,
  fields,
  adjustments,
  onChange,
  defaultOpen,
}: {
  label: string;
  /** Stable key for `useStatefulId`. Defaults to a slug of `label` if
   *  omitted; passing an explicit id keeps the persisted slot stable
   *  across label-text edits. */
  id?: string;
  fields: readonly { key: string; label: string; min: number; max: number }[];
  adjustments: Adjustments;
  onChange: (key: keyof Adjustments, value: number) => void;
  defaultOpen?: boolean;
}) {
  const slug = (id ?? label).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const [open, setOpen] = useStatefulId<boolean>(
    `image-editor:section:${slug}:open`,
    defaultOpen ?? false,
  );
  const hasChanges = fields.some(
    (f) => adjustments[f.key as keyof Adjustments] !== 0,
  );

  return (
    <div className={`page-image-editor__adj-section ${open ? "page-image-editor__adj-section--open" : ""} border-b border-border/30`}>
      <button
        onClick={() => setOpen(!open)}
        className="page-image-editor__adj-section-header w-full flex items-center justify-between px-4 py-2 hover:bg-foreground/[0.04]"
      >
        <span className="page-image-editor__adj-section-title text-sm font-medium flex items-center gap-2">
          {label}
          {hasChanges && (
            <span className="page-image-editor__adj-section-indicator w-1.5 h-1.5 rounded-full bg-primary" />
          )}
        </span>
        <ChevronDown
          size={12}
          className={`page-image-editor__adj-section-chevron ${open ? "" : "-rotate-90"}`}
        />
      </button>
      {open && (
        <div className="page-image-editor__adj-section-body px-4 pb-3 flex flex-col gap-3">
          {fields.map((f) => (
            <RangeSlider
              key={f.key}
              label={f.label}
              value={adjustments[f.key as keyof Adjustments]}
              onChange={(v) => onChange(f.key as keyof Adjustments, v)}
              min={f.min}
              max={f.max}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Crop drag types ─────────────────────────────────────────────────

type CropDragInfo =
  | null
  | { type: "draw"; startX: number; startY: number }
  | { type: "move"; offsetX: number; offsetY: number }
  | { type: "resize"; anchorX: number; anchorY: number };

// ── Main component ──────────────────────────────────────────────────

import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { ImageEditorDataSource } from "../adapter/index.js";
import type { ImportedImage } from "../adapter/types.js";
import { pictureOf, projectName, sessionOfPicture, takePicture, workKey } from "../lib/toolSession.js";
import { siteImageOf, type SiteImageOrigin } from "../adapter/siteImage.js";
import { canSaveOver, changedOnDisk, folderImageOf, sha256OfBase64, type FolderImageOrigin } from "../adapter/folderImage.js";

interface ImageEditorPageProps {
  ctx: AppletCtx;
  adapter: ImageEditorDataSource;
  docState: import("@rightplace/applet-sdk/v2").AppletStateApi;
  prefsState: import("@rightplace/applet-sdk/v2").AppletStateApi;
}

type CloseConfirmTarget =
  | { kind: "image" }
  | { kind: "content-overlay"; id: string };

export default function ImageEditorPage({ ctx, adapter, docState, prefsState }: ImageEditorPageProps) {
  const sessionId = ctx.resourceId ?? "image-editor";
  const projectId: string | undefined = undefined;
  const tabPath = `/tab/imageeditor/${sessionId}`;
  const openedAs = ctx.openedAs ?? appletOpenedAs(ctx.resourceId);
  const toolMode = openedAs === "tool";
  // A Resource keeps its image in its own folder (0.3): the page opens,
  // saves and imports through it, and agent tools edit the same file.
  const folderMode = openedAs === "resource";
  const updateTabMeta = useCallback(
    (_path: string, meta: { title?: string; dirty?: boolean; loading?: boolean }) => {
      const patch: Record<string, unknown> = {};
      if (meta.title !== undefined) patch.title = meta.title;
      if (meta.dirty !== undefined) patch.dirty = meta.dirty;
      if (Object.keys(patch).length > 0) {
        void ctx.sdk.workspaces?.updateTab?.(patch as never)?.catch?.(() => {});
      }
    },
    [ctx],
  );
  void projectId;

  const editor = useImageEditor();
  const [reloadTick, setReloadTick] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const knownBase64Ref = useRef<{ path: string; data: string } | null>(null);
  const suppressLoadPathRef = useRef<string | null>(null);
  // These atoms are module-scope and consumed by ImageEditorPanel/host
  // OUTSIDE this page's defineAppletState Provider tree. Route them to
  // the default store so cross-tree readers actually see updates.
  const setEditorInfo = useDefaultSetAtom(imageEditorInfoAtom);
  const setRightPanelOpen = useDefaultSetAtom(rightPanelOpenAtom);

  // Tool-panel containers live inside this page's own ImageEditorPanel
  // (rendered in the right-side strip). Both trees use the default Jotai
  // store, so the page portals each tool panel into the matching container
  // without reaching across a frame boundary.
  const [panelContainers, setPanelContainers] = useState<Map<string, HTMLDivElement>>(
    () => getDefaultStore().get(imageEditorPanelContainersAtom) ?? new Map(),
  );
  useEffect(() => {
    const store = getDefaultStore();
    const sync = () => setPanelContainers(store.get(imageEditorPanelContainersAtom) ?? new Map());
    sync();
    return store.sub(imageEditorPanelContainersAtom, sync);
  }, []);

  const tabId = useTabId();
  const _isTabActive = useIsTabActive();
  // When rendered as a meta page (no tab context), always consider active
  const isTabActive = tabId === null ? true : _isTabActive;

  // Tell the widget panel system this is an image editor context
  // (needed for meta-page routes where there's no active pane tab)
  const setMetaSubTab = useDefaultSetAtom(metaPageSubTabAtom);
  useEffect(() => {
    setMetaSubTab("image-editor");
    return () => setMetaSubTab(null);
  }, [setMetaSubTab]);

  // ── File path ─────────────────────────────────────────────────
  // Persisted via Pattern A (`useStatefulId`) — the AppletStateBridge
  // installed by `defineApplet` writes the value to
  // `applet_state[ui:image-editor:<resourceKey>:file-path]` and
  // rehydrates on next mount. Keyed per-resource so split panes /
  // multiple resources don't clobber each other.
  const [filePath, setFilePath, filePathHydrated] = useStatefulId<string | null>(
    `image-editor:${sessionId}:file-path`,
    null,
  );

  // ── WP origin (for save-back-to-WordPress) ─────────────────────
  // Pattern C — per-resource snapshot atom. Cascade-deletes with the resource.
  const wpOrigin = docState.useAtomValue(wpOriginAtom);
  const setWpOrigin = docState.useSetAtom(wpOriginAtom);
  // The Local Folder file it came from, in the same way.
  const folderOrigin = docState.useAtomValue(folderOriginAtom);
  const setFolderOrigin = docState.useSetAtom(folderOriginAtom);

  // Embedded mode — set by openers that host the editor inside their own
  // chrome (e.g. WP media's content overlay). Hides the editor's own
  // Close + Open-Image buttons since the host provides close + the session
  // is bound to a specific file.
  const [embedded, setEmbedded] = useState(false);

  // ── Open-seed handoff ("Open in Image Editor" from WP media / Files) ──
  // The opener stages `tab_seed/image-editor:<rawSessionId>` =
  // { filePath, wpOrigin } then mounts this applet. Util/modal mounts prefix
  // the resourceId with `tool:<appletId>:`, so recover the raw session id to
  // read the seed. Restores the host-page seed read lost in the bundle port
  // (a094205b5); without it a fresh tool-session has null filePath and never
  // loads the image.
  const seedLoadedRef = useRef(false);
  /** Set below, once opening an image is defined. */
  const openSiteImageRef = useRef<(image: SiteImageOrigin) => Promise<void>>(async () => {});
  const openPictureRef = useRef<(copy: string) => Promise<void>>(async () => {});
  const openFolderFileRef = useRef<(image: FolderImageOrigin) => Promise<void>>(async () => {});
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const sourceQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const queueSourcePersist = useCallback((source: PersistedImageSource) => {
    const run = () => persistImageSource(ctx, sessionId, source).catch((error) => {
      console.warn("[image-editor] Could not keep the image source for reload:", error);
    });
    sourceQueueRef.current = sourceQueueRef.current.then(run, run);
    return sourceQueueRef.current;
  }, [ctx, sessionId]);
  const queueSourceClear = useCallback(() => {
    const run = () => clearImageSource(ctx, sessionId).catch((error) => {
      console.warn("[image-editor] Could not clear the saved image source:", error);
    });
    sourceQueueRef.current = sourceQueueRef.current.then(run, run);
    return sourceQueueRef.current;
  }, [ctx, sessionId]);
  useEffect(() => {
    if (seedLoadedRef.current) return;
    if (!filePathHydrated) return; // wait until persisted state settles
    seedLoadedRef.current = true;
    if (filePath) return; // already have a file — don't override
    const rawId = (ctx.resourceId ?? "").replace(/^tool:[^:]+:/, "");
    if (!rawId) return;
    void (async () => {
      try {
        type Seed = { filePath?: string; wpOrigin?: { resourceId: string; attachmentId: number }; embedded?: boolean };
        const workspaces = (ctx.sdk as unknown as { workspaces?: { takeSeed?(): Promise<unknown> } }).workspaces;
        const seed = workspaces?.takeSeed ? ((await workspaces.takeSeed()) as Seed | null | undefined) : null;
        const picture = folderMode ? pictureOf(seed) : null;
        if (picture) {
          await openPictureRef.current(picture);
          return;
        }
        const image = siteImageOf(seed);
        if (image) {
          await openSiteImageRef.current(image);
          return;
        }
        const folderFile = folderImageOf(seed);
        if (folderFile) {
          await openFolderFileRef.current(folderFile);
          return;
        }
        if (seed && typeof seed === "object") {
          if (seed.wpOrigin) setWpOrigin(seed.wpOrigin);
          if (seed.embedded) setEmbedded(true);
          if (seed.filePath) {
            setFilePath(seed.filePath);
            return;
          }
        }
      } catch {
        /* best-effort seed */
      }
      // A Resource keeps its image as `configJson.filePath` (0.3). The page's
      // own remembered path is per view, so a view that has none (a new
      // window, the browser) opens the Resource's image from there.
      if (!folderMode) return;
      try {
        const config = await ctx.sdk.resource?.getConfig<{ filePath?: unknown }>(rawId);
        const saved = config?.filePath;
        if (typeof saved === "string" && saved && !isOutsideFolder(saved)) setFilePath(saved);
      } catch {
        /* no saved image: the page shows its start screen */
      }
    })();
  }, [filePathHydrated, filePath, ctx, setFilePath, setWpOrigin, folderMode]);

  // ── Tool state ────────────────────────────────────────────────

  // Pattern C per-resource active tool. The legacy module-scope
  // `imageEditorActiveToolAtom` remains as a display-only mirror that
  // cross-tree readers (`WidgetPanel`) consume; we set it from the
  // mirror useEffect below.
  const activeTool = docState.useAtomValue(activeToolAtom);
  const setActiveTool = docState.useSetAtom(activeToolAtom);
  const setMirroredActiveTool = useDefaultSetAtom(imageEditorActiveToolAtom);
  useEffect(() => { setMirroredActiveTool(activeTool); }, [activeTool, setMirroredActiveTool]);
  useEffect(() => () => setMirroredActiveTool(null), [setMirroredActiveTool]);

  const [loadError, setLoadError] = useState<ImageLoadErrorDetails | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [guides, setGuides] = useState<{ axis: "h" | "v"; position: number }[]>([]);
  // Pattern A — global UI pref, single key shared across every image-editor instance.
  const [showRulers, setShowRulers] = useStatefulId<boolean>(
    "image-editor:prefs:show-rulers",
    true,
  );

  // Zoom & Pan — Pattern C `viewportAtom` (per-resource).
  // Backwards-compat local shim: `setZoom/setPanX/setPanY` keep the
  // existing call shape; updates that change all three at once should
  // call `setViewport({ zoom, panX, panY })` directly to coalesce
  // into one snapshot flush.
  const viewport = docState.useAtomValue(viewportAtom);
  const setViewport = docState.useSetAtom(viewportAtom);
  const zoom = viewport.zoom;
  const panX = viewport.panX;
  const panY = viewport.panY;
  const setZoom = useMemo(() => fieldSetter(setViewport, "zoom"), [setViewport]);
  const setPanX = useMemo(() => fieldSetter(setViewport, "panX"), [setViewport]);
  const setPanY = useMemo(() => fieldSetter(setViewport, "panY"), [setViewport]);

  // Was previously used to skip auto-fit when a saved viewport seed
  // existed. With Pattern C the snapshot rehydrates async; we treat any
  // non-default zoom as "user has a saved viewport" and skip auto-fit.
  const hadSavedViewportRef = useRef(false);
  useEffect(() => {
    if (zoom !== 1 || panX !== 0 || panY !== 0) hadSavedViewportRef.current = true;
  }, [zoom, panX, panY]);
  const zoomRef = useRef(zoom);
  const panXRef = useRef(panX);
  const panYRef = useRef(panY);
  // Keep refs in sync with state
  zoomRef.current = zoom;
  panXRef.current = panX;
  panYRef.current = panY;
  const panDragRef = useRef<{ startX: number; startY: number; startPanX: number; startPanY: number } | null>(null);
  const spaceDownRef = useRef(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  // ── Pan boundary clamping ──────────────────────────────────────
  // Limits panning so the image can't be scrolled completely out of sight.
  // Uses a ref so it works inside the wheel handler (stable closure).
  const editorDimsRef = useRef(editor.dims);
  editorDimsRef.current = editor.dims;

  const clampPan = useCallback((pxVal: number, pyVal: number, z: number) => {
    const el = containerRef.current;
    const dims = editorDimsRef.current;
    if (!el || dims.w === 0) return { px: pxVal, py: pyVal };
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    const imgW = dims.w * z;
    const imgH = dims.h * z;
    // Keep at least 50px of image visible in the viewport
    const keep = 50;
    return {
      px: Math.max(-imgW + keep, Math.min(cw - keep, pxVal)),
      py: Math.max(-imgH + keep, Math.min(ch - keep, pyVal)),
    };
  }, []);

  // Crop
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const cropDragRef = useRef<CropDragInfo>(null);
  const [cropAspect, setCropAspect] = useState<number | null>(null); // null = free

  // ── Tool prefs (Pattern C — global, shared across instances) ──
  // Local `prop/setProp` names preserved so the rest of this 2700-line
  // file doesn't need a global rename. Each setProp dispatches a
  // functional updater on the underlying atom — atomic, no read-modify-
  // write race. Persists once per 5s debounce window into
  // `applet_state[ui:image-editor:prefs]`.
  const brush = prefsState.useAtomValue(brushPrefsAtom);
  const setBrush = prefsState.useSetAtom(brushPrefsAtom);
  const brushColor = brush.color;
  const brushSize = brush.size;
  const setBrushColor = useMemo(() => fieldSetter(setBrush, "color"), [setBrush]);
  const setBrushSize = useMemo(() => fieldSetter(setBrush, "size"), [setBrush]);

  const [sampledColor, setSampledColor] = useState<string | null>(null);
  const isDrawingRef = useRef(false);
  // Pattern C per-resource sub-tool. Legacy `legacyDrawSubToolAtom` is
  // kept as a display mirror for cross-tree readers.
  const drawSubTool = docState.useAtomValue(drawSubToolAtom);
  const setDrawSubTool = docState.useSetAtom(drawSubToolAtom);
  const setMirroredDrawSubTool = useDefaultSetAtom(legacyDrawSubToolAtom);
  useEffect(() => { setMirroredDrawSubTool(drawSubTool); }, [drawSubTool, setMirroredDrawSubTool]);

  // Cursor tracking for brush cursor (ref to avoid re-renders on every mouse move)
  const cursorScreenRef = useRef<{ x: number; y: number } | null>(null);
  const [cursorOverCanvas, setCursorOverCanvas] = useState(false);

  // Shape drag state
  const shapeDragRef = useRef<{ startX: number; startY: number } | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const shape = prefsState.useAtomValue(shapePrefsAtom);
  const setShape = prefsState.useSetAtom(shapePrefsAtom);
  const shapeFill = shape.fill;
  const shapeFillColor = shape.fillColor;
  const shapeStroke = shape.stroke;
  const shapeStrokeColor = shape.strokeColor;
  const shapeStrokeWidth = shape.strokeWidth;
  const shapeOpacity = shape.opacity;
  const rectCornerRadius = shape.rectCornerRadius;
  const polygonSides = shape.polygonSides;
  const starPoints = shape.starPoints;
  const starInnerRatio = shape.starInnerRatio;
  const lineCap = shape.lineCap;
  const setShapeFill = useMemo(() => fieldSetter(setShape, "fill"), [setShape]);
  const setShapeFillColor = useMemo(() => fieldSetter(setShape, "fillColor"), [setShape]);
  const setShapeStroke = useMemo(() => fieldSetter(setShape, "stroke"), [setShape]);
  const setShapeStrokeColor = useMemo(() => fieldSetter(setShape, "strokeColor"), [setShape]);
  const setShapeStrokeWidth = useMemo(() => fieldSetter(setShape, "strokeWidth"), [setShape]);
  const setShapeOpacity = useMemo(() => fieldSetter(setShape, "opacity"), [setShape]);
  const setRectCornerRadius = useMemo(() => fieldSetter(setShape, "rectCornerRadius"), [setShape]);
  const setPolygonSides = useMemo(() => fieldSetter(setShape, "polygonSides"), [setShape]);
  const setStarPoints = useMemo(() => fieldSetter(setShape, "starPoints"), [setShape]);
  const setStarInnerRatio = useMemo(() => fieldSetter(setShape, "starInnerRatio"), [setShape]);
  const setLineCap = useMemo(() => fieldSetter(setShape, "lineCap"), [setShape]);

  // Fill tool
  const fill = prefsState.useAtomValue(fillPrefsAtom);
  const setFill = prefsState.useSetAtom(fillPrefsAtom);
  const fillTolerance = fill.tolerance;
  const setFillTolerance = useMemo(() => fieldSetter(setFill, "tolerance"), [setFill]);

  // ── Annotate tool state ───────────────────────────────────────
  const annotateSubTool = docState.useAtomValue(annotateSubToolAtom);
  const setAnnotateSubTool = docState.useSetAtom(annotateSubToolAtom);
  const setMirroredAnnotateSubTool = useDefaultSetAtom(legacyAnnotateSubToolAtom);
  useEffect(() => { setMirroredAnnotateSubTool(annotateSubTool); }, [annotateSubTool, setMirroredAnnotateSubTool]);

  const annotate = prefsState.useAtomValue(annotatePrefsAtom);
  const setAnnotate = prefsState.useSetAtom(annotatePrefsAtom);
  const annotateColor = annotate.color;
  const annotateThickness = annotate.thickness;
  const annotateOpacity = annotate.opacity;
  const arrowHeadSize = annotate.arrowHeadSize;
  const blurStrength = annotate.blurStrength;
  const pixelateSize = annotate.pixelateSize;
  const setAnnotateColor = useMemo(() => fieldSetter(setAnnotate, "color"), [setAnnotate]);
  const setAnnotateThickness = useMemo(() => fieldSetter(setAnnotate, "thickness"), [setAnnotate]);
  const setAnnotateOpacity = useMemo(() => fieldSetter(setAnnotate, "opacity"), [setAnnotate]);
  const setArrowHeadSize = useMemo(() => fieldSetter(setAnnotate, "arrowHeadSize"), [setAnnotate]);
  const setBlurStrength = useMemo(() => fieldSetter(setAnnotate, "blurStrength"), [setAnnotate]);
  const setPixelateSize = useMemo(() => fieldSetter(setAnnotate, "pixelateSize"), [setAnnotate]);

  // Ephemeral annotate state — input buffers + counters, NOT persisted
  const [calloutText, setCalloutText] = useState("");
  const [labelText, setLabelText] = useState("Label");
  const [markerNumber, setMarkerNumber] = useState(1);
  const annotDragRef = useRef<{ startX: number; startY: number } | null>(null);
  const curvedArrowPointsRef = useRef<{ x: number; y: number }[]>([]);

  // ── Text tool state ───────────────────────────────────────────
  // In-progress edit buffers — ephemeral by design.
  const [editingTextLayerId, setEditingTextLayerId] = useState<string | null>(null);
  const [editingTextData, setEditingTextData] = useState<TextLayerData | null>(null);
  const editingTextBackupRef = useRef<TextLayerData | null>(null);
  const isNewTextLayerRef = useRef(false);
  // The text typed into the panel — ephemeral; persisting it would
  // resurrect old captions on every reopen.
  const [textInput, setTextInput] = useState("Text");

  // Text styling defaults — Pattern C, global prefs.
  const text = prefsState.useAtomValue(textPrefsAtom);
  const setText = prefsState.useSetAtom(textPrefsAtom);
  const textFont = text.font;
  const textSize = text.size;
  const textWeight = text.weight;
  const textStyle = text.style;
  const textColor = text.color;
  const textStroke = text.stroke;
  const textStrokeColor = text.strokeColor;
  const textStrokeWidth = text.strokeWidth;
  const textShadow = text.shadow;
  const textShadowX = text.shadowX;
  const textShadowY = text.shadowY;
  const textShadowBlur = text.shadowBlur;
  const textShadowColor = text.shadowColor;
  const textAlign = text.align;
  const textLetterSpacing = text.letterSpacing;
  const textLineHeight = text.lineHeight;
  const setTextFont = useMemo(() => fieldSetter(setText, "font"), [setText]);
  const setTextSize = useMemo(() => fieldSetter(setText, "size"), [setText]);
  const setTextWeight = useMemo(() => fieldSetter(setText, "weight"), [setText]);
  const setTextStyle = useMemo(() => fieldSetter(setText, "style"), [setText]);
  const setTextColor = useMemo(() => fieldSetter(setText, "color"), [setText]);
  const setTextStroke = useMemo(() => fieldSetter(setText, "stroke"), [setText]);
  const setTextStrokeColor = useMemo(() => fieldSetter(setText, "strokeColor"), [setText]);
  const setTextStrokeWidth = useMemo(() => fieldSetter(setText, "strokeWidth"), [setText]);
  const setTextShadow = useMemo(() => fieldSetter(setText, "shadow"), [setText]);
  const setTextShadowX = useMemo(() => fieldSetter(setText, "shadowX"), [setText]);
  const setTextShadowY = useMemo(() => fieldSetter(setText, "shadowY"), [setText]);
  const setTextShadowBlur = useMemo(() => fieldSetter(setText, "shadowBlur"), [setText]);
  const setTextShadowColor = useMemo(() => fieldSetter(setText, "shadowColor"), [setText]);
  const setTextAlign = useMemo(() => fieldSetter(setText, "align"), [setText]);
  const setTextLetterSpacing = useMemo(() => fieldSetter(setText, "letterSpacing"), [setText]);
  const setTextLineHeight = useMemo(() => fieldSetter(setText, "lineHeight"), [setText]);

  // Enter text editing mode — sync panel from layer, clear canvas
  const enterTextEditMode = useCallback((layerId: string) => {
    const stack = editor.layerStackRef.current;
    if (!stack) return;
    const node = stack.nodes.find((n) => n.id === layerId);
    if (!node || node.type !== "layer" || !node.textData) return;
    const td = node.textData;
    // Store backup for cancel
    editingTextBackupRef.current = { ...td };
    // Set editing state from layer data
    setEditingTextData({ ...td });
    // Sync panel from layer
    setTextInput(td.text);
    setTextFont(td.fontFamily);
    setTextSize(td.fontSize);
    setTextWeight(td.fontWeight);
    setTextStyle(td.fontStyle);
    setTextColor(td.color);
    setTextStroke(!!td.strokeColor);
    if (td.strokeColor) setTextStrokeColor(td.strokeColor);
    setTextStrokeWidth(td.strokeWidth);
    const hasShadow = td.shadowBlur > 0 || td.shadowOffsetX !== 0 || td.shadowOffsetY !== 0;
    setTextShadow(hasShadow);
    setTextShadowX(td.shadowOffsetX);
    setTextShadowY(td.shadowOffsetY);
    setTextShadowBlur(td.shadowBlur);
    setTextShadowColor(td.shadowColor);
    setTextAlign(td.alignment);
    setTextLetterSpacing(td.letterSpacing);
    setTextLineHeight(td.lineHeight);
    // Clear canvas — overlay shows the text during editing
    editor.clearTextLayerCanvas(layerId);
    setEditingTextLayerId(layerId);
  }, [editor]);

  // Sync panel property changes → editingTextData (while editing)
  useEffect(() => {
    if (!editingTextLayerId) return;
    setEditingTextData(prev => {
      if (!prev) return null;
      return {
        ...prev,
        text: textInput,
        fontFamily: textFont,
        fontSize: textSize,
        fontWeight: textWeight,
        fontStyle: textStyle,
        color: textColor,
        strokeColor: textStroke ? textStrokeColor : null,
        strokeWidth: textStrokeWidth,
        shadowOffsetX: textShadow ? textShadowX : 0,
        shadowOffsetY: textShadow ? textShadowY : 0,
        shadowBlur: textShadow ? textShadowBlur : 0,
        shadowColor: textShadowColor,
        alignment: textAlign,
        letterSpacing: textLetterSpacing,
        lineHeight: textLineHeight,
      };
    });
  }, [editingTextLayerId, textInput, textFont, textSize, textWeight, textStyle, textColor, textStroke, textStrokeColor, textStrokeWidth, textShadow, textShadowX, textShadowY, textShadowBlur, textShadowColor, textAlign, textLetterSpacing, textLineHeight]);

  // ── Selection tool state ──────────────────────────────────────
  const selectSubTool = docState.useAtomValue(selectSubToolAtom);
  const setSelectSubTool = docState.useSetAtom(selectSubToolAtom);
  const setMirroredSelectSubTool = useDefaultSetAtom(legacySelectSubToolAtom);
  useEffect(() => { setMirroredSelectSubTool(selectSubTool); }, [selectSubTool, setMirroredSelectSubTool]);

  const [selectionState, setSelectionState] = useAtom(selectionStateAtom);

  const select = prefsState.useAtomValue(selectPrefsAtom);
  const setSelect = prefsState.useSetAtom(selectPrefsAtom);
  const selectMode = select.mode;
  const featherRadius = select.featherRadius;
  const wandTolerance = select.wandTolerance;
  const setSelectMode = useMemo(() => fieldSetter(setSelect, "mode"), [setSelect]);
  const setFeatherRadius = useMemo(() => fieldSetter(setSelect, "featherRadius"), [setSelect]);
  const setWandTolerance = useMemo(() => fieldSetter(setSelect, "wandTolerance"), [setSelect]);

  const [selectionProcessing, setSelectionProcessing] = useState(false);
  const selectDragRef = useRef<{ startX: number; startY: number } | null>(null);
  const lassoPointsRef = useRef<{ x: number; y: number }[]>([]);
  const polySelectPointsRef = useRef<{ x: number; y: number }[]>([]);

  // Gradient tool
  const gradientDragRef = useRef<{ startX: number; startY: number } | null>(null);
  const gradient = prefsState.useAtomValue(gradientPrefsAtom);
  const setGradient = prefsState.useSetAtom(gradientPrefsAtom);
  const gradientType = gradient.type;
  const gradientStartColor = gradient.startColor;
  const gradientEndColor = gradient.endColor;
  const setGradientType = useMemo(() => fieldSetter(setGradient, "type"), [setGradient]);
  const setGradientStartColor = useMemo(() => fieldSetter(setGradient, "startColor"), [setGradient]);
  const setGradientEndColor = useMemo(() => fieldSetter(setGradient, "endColor"), [setGradient]);

  // Pen / Bezier tool
  const [penAnchors, setPenAnchors] = useState<BezierAnchor[]>([]);
  const penMousePosRef = useRef<{ x: number; y: number } | null>(null);
  const penDragRef = useRef<{ anchorIdx: number } | null>(null);
  const [penClosed, setPenClosed] = useState(false);

  // Resize
  const [resizeWStr, setResizeWStr] = useState("");
  const [resizeHStr, setResizeHStr] = useState("");
  const [lockAspect, setLockAspect] = useState(true);
  const aspectRatioRef = useRef(1);
  const originalDimsRef = useRef({ w: 0, h: 0 });

  // Auto-save
  const [autoSaveEnabled, setAutoSaveEnabled] = useAppletUiState<boolean>(ctx, "image-editor:autosave-v2", false);
  const autoSaveIntervalSec = 60;
  const [lastAutoSave, setLastAutoSave] = useState<number>(0);
  const [saving, setSaving] = useState(false);

  // ── Fit to view ─────────────────────────────────────────────

  const computeFitView = useCallback(() => {
    const el = containerRef.current;
    if (!el || editor.dims.w === 0 || editor.dims.h === 0) return;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    const z = Math.min(cw / editor.dims.w, ch / editor.dims.h, 1);
    setZoom(z);
    setPanX((cw - editor.dims.w * z) / 2);
    setPanY((ch - editor.dims.h * z) / 2);
  }, [editor.dims]);

  // Auto-fit when image dims change (rotate, crop, resize).
  // On initial load, skip if we have a saved viewport to restore.
  const hasRestoredViewport = useRef(false);
  useEffect(() => {
    if (!editor.loaded || editor.dims.w === 0) return;
    if (!hasRestoredViewport.current && hadSavedViewportRef.current) {
      // First load with saved viewport — don't override, just mark restored
      hasRestoredViewport.current = true;
      return;
    }
    hasRestoredViewport.current = true;
    computeFitView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.dims.w, editor.dims.h, editor.loaded]);

  // ── Image loading ─────────────────────────────────────────────

  // Save goes back to where the image came from, so another image must not keep that place.
  /** Which image is open, so a save that ends late does not write its result to the next one. */
  const openedRef = useRef(0);
  const forgetOrigin = useCallback(() => {
    openedRef.current += 1;
    setWpOrigin(null);
    setFolderOrigin(null);
  }, [setWpOrigin, setFolderOrigin]);

  const openImage = useCallback(
    (path: string, knownBase64?: string) => {
      knownBase64Ref.current = knownBase64 ? { path, data: knownBase64 } : null;
      forgetOrigin();
      setSaveNotice(null);
      setFilePath(path);
      setActiveTool(null);
      setCropRect(null);
      setLoadError(null);
      setSelectionState(null);
      selectDragRef.current = null;
      lassoPointsRef.current = [];
      polySelectPointsRef.current = [];
      // The backend's import keeps `configJson.filePath` (0.3); the page
      // no longer writes the Resource's config.
    },
    [sessionId, setSelectionState, forgetOrigin],
  );

  // An image of a WordPress site: read through the site's Applet; Save puts it back there.
  openSiteImageRef.current = async ({ resourceId, attachmentId, sourceUrl, name }) => {
    updateTabMeta(tabPath, { title: name });
    setSaveNotice(`Opening ${name}…`);
    try {
      const data = await adapter.readSiteImage({ resourceId, sourceUrl, name });
      openImage(name, data);
      setWpOrigin({ resourceId, attachmentId });
    } catch (error) {
      console.error("[image-editor] Could not read the site's image:", error);
      setSaveNotice(`${name} could not be opened: ${errorText(error)}`);
    }
  };

  // An image of a Local Folder: read through that Applet; Save writes it back there.
  openFolderFileRef.current = async (image) => {
    updateTabMeta(tabPath, { title: image.name });
    setSaveNotice(`Opening ${image.name}…`);
    try {
      const data = await adapter.readFolderImage({ hostUuid: image.resourceId, folder: image.folder, path: image.path });
      const sha256 = await sha256OfBase64(data);
      openImage(image.name, data);
      setFolderOrigin({ ...image, sha256 });
    } catch (error) {
      console.error("[image-editor] Could not read the folder's image:", error);
      setSaveNotice(`${image.name} could not be opened: ${errorText(error)}`);
    }
  };

  useEffect(() => {
    if (!filePath) return;
    const initialName = pathBasename(filePath, "Image Editor");
    updateTabMeta(tabPath, { title: initialName });
    if (suppressLoadPathRef.current === filePath) {
      suppressLoadPathRef.current = null;
      return;
    }
    let cancelled = false;
    setLoadError(null);
    // Load the bytes as a base64 data URL. Used directly for embedded opens
    // (WP-media staged files under /var/folders/.../rightplace-wp-drag live
    // outside the asset-protocol scope, so asset:// is blocked by CORS in the
    // packaged app's rpapp:// origin), and as a fallback when asset:// fails.
    const loadViaBase64 = async () => {
      if (folderMode && isOutsideFolder(filePath)) {
        // An older Resource whose image is still outside its folder.
        setLoadError(describeOutsideFolder(filePath));
        return;
      }
      const known = knownBase64Ref.current;
      let sourceOrigin: "known" | "restored" | "backend" = "backend";
      if (known && known.path === filePath) {
        sourceOrigin = "known";
      } else if (!folderMode) {
        const restored = await loadImageSource(ctx, sessionId);
        if (cancelled) return;
        if (restored) {
          if (restored.kind === "rpimg") {
            try {
              const bin = atob(restored.dataBase64);
              const rawData = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) rawData[i] = bin.charCodeAt(i);
              await editor.loadProjectFromBytes(rawData);
              knownBase64Ref.current = { path: filePath, data: restored.dataBase64 };
              setSelectionState(null);
              setActiveTool(null);
              return;
            } catch (error) {
              if (!cancelled) {
                console.error("[image-editor] Could not restore the saved project:", error);
                setLoadError(describeImageLoadFailure(error, filePath));
              }
              return;
            }
          }
          knownBase64Ref.current = { path: filePath, data: restored.dataBase64 };
          sourceOrigin = "restored";
        } else if (toolMode) {
          // Tool tabs have no Resource-backed file path: a legacy tab with a
          // persisted path but no saved source returns to the empty state.
          setFilePath(null);
          updateTabMeta(tabPath, { title: "Image Editor", dirty: false });
          return;
        }
      }

      let loadedBase64: string | null = null;
      await loadImageViaBase64({
        filePath,
        openImage: async (args) => {
          const cached = knownBase64Ref.current;
          if (cached && cached.path === args.path) {
            loadedBase64 = cached.data;
            return cached.data;
          }
          if (toolMode) {
            const restored = await loadImageSource(ctx, sessionId);
            if (restored && restored.kind === "image") {
              knownBase64Ref.current = { path: args.path, data: restored.dataBase64 };
              loadedBase64 = restored.dataBase64;
              return restored.dataBase64;
            }
            throw new Error("The image source is no longer available. Open the image again.");
          }
          const data = await adapter.openImage(args);
          loadedBase64 = data;
          return data;
        },
        loadDataUrl: async (dataUrl) => {
          if (cancelled) return;
          await editor.load(dataUrl);
        },
      });
      if (!cancelled && loadedBase64 && sourceOrigin !== "restored" && !folderMode) {
        void queueSourcePersist({
          name: pathBasename(filePath, "image"),
          kind: "image",
          dataBase64: loadedBase64,
        });
      }
    };
    (async () => {
      try {
        await loadViaBase64();
      } catch (error) {
        if (!cancelled) {
          const details = describeImageLoadFailure(error, filePath);
          console.error("[image-editor] Image load failed:", {
            filePath,
            stage: details.stage,
            error: details.technicalDetails,
          });
          setLoadError(details);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath, reloadTick, embedded]);

  // ── Live reload when agent tools modify the image on disk ──
  useRefreshOnToolCompleted(
    ctx,
    { appletId: "@rightplace/image-editor" },
    () => setReloadTick((t) => t + 1),
    { includeSelf: true },
  );

  // ── Dirty state → tab indicator ──────────────────────────────

  useEffect(() => {
    updateTabMeta(tabPath, { dirty: editor.isDirty });
  }, [editor.isDirty, tabPath, updateTabMeta]);

  // ── Write editor info to widget atom ──────────────────────────

  // Debounce zoom updates to editor info atom — avoid 60 writes/sec during scroll
  const editorInfoTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!isTabActive || !filePath || !editor.loaded) { setEditorInfo(null); return; }
    clearTimeout(editorInfoTimerRef.current);
    editorInfoTimerRef.current = setTimeout(() => {
      setEditorInfo({ filePath, dims: editor.dims, zoom, isDirty: editor.isDirty });
      // Persist viewport alongside file path
      // viewport persistence: bundle v1 uses in-memory only; host ctx.sdk.viewState wiring is future work.
    }, 50);
    return () => clearTimeout(editorInfoTimerRef.current);
  }, [isTabActive, filePath, editor.loaded, editor.dims, zoom, panX, panY, editor.isDirty, setEditorInfo, sessionId]);

  useEffect(() => () => setEditorInfo(null), [setEditorInfo]);
  useEffect(() => () => setActiveTool(null), [setActiveTool]);

  // ── Sync layer state to atoms for LayerPanel ────────────────
  // LayerPanel is rendered via createPortal inside this page, so it
  // inherits the scoped Provider — write to the scoped store to match.
  const setLayers = useSetAtom(imageEditorLayersAtom);
  const setActiveLayerId = useSetAtom(imageEditorActiveLayerIdAtom);

  useEffect(() => {
    if (!isTabActive) { return; }
    const stack = editor.layerStackRef.current;
    if (!stack) { setLayers([]); setActiveLayerId(null); return; }
    setLayers([...stack.nodes]);
    setActiveLayerId(stack.activeLayerId);
  }, [isTabActive, editor.layerStackRef, editor.dims, editor.historyIndex, editor.layerRevision, setLayers, setActiveLayerId]);

  useEffect(() => () => { setLayers([]); setActiveLayerId(null); }, [setLayers, setActiveLayerId]);

  // ── Rendering via rAF ───────────────────────────────────────

  useEffect(() => {
    if (!editor.loaded) return;
    editor.setRenderOpts({
      cropRect: activeTool === "crop" ? cropRect : null,
      zoom,
      panX,
      panY,
      previewRotation: 0, // only RotatePanel sets non-zero via onPreview
      levelsConfig: null, // only LevelsPanel sets non-null via onPreview
      curvesLUT: null, // only CurvesPanel sets non-null via onPreview
      guides,
    });
  }, [editor.loaded, editor.setRenderOpts, activeTool, cropRect, zoom, panX, panY, guides]);

  // scheduleRender callback ref for imperative re-renders (draw tool)
  const scheduleRenderRef = useRef(() => {});
  scheduleRenderRef.current = () => editor.scheduleRender();

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !editor.loaded) return;
    const ro = new ResizeObserver(() => {
      // Re-render at current zoom/pan — don't reset view on tab switch
      editor.scheduleRender();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [editor.loaded, editor.scheduleRender]);

  // ── Dialogs ───────────────────────────────────────────────────

  /** Open an image kept in the Resource's folder (`path` is inside it). */
  const openFolderImage = useCallback(async (path: string) => {
    setLoadError(null);
    if (path.toLowerCase().endsWith(".rpimg")) {
      const data = await adapter.openImage({ path });
      const bin = atob(data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await editor.loadProjectFromBytes(bytes);
      knownBase64Ref.current = { path, data };
      suppressLoadPathRef.current = path;
      setFilePath(path);
      setSelectionState(null);
      setActiveTool(null);
      return;
    }
    openImage(path);
  }, [adapter, editor, openImage, setFilePath, setSelectionState, setActiveTool]);

  // The tool's tab became this Resource: its picture goes into the Resource's folder.
  openPictureRef.current = async (copy) => {
    try {
      const picture = await takePicture(ctx, copy);
      const imported = await adapter.importImage({ name: picture.name, data: picture.dataBase64 });
      await openFolderImage(imported.path);
    } catch (error) {
      console.error("[image-editor] The tool's picture was not kept:", error);
      setSaveNotice(`The picture could not be brought in: ${errorText(error)}`);
    }
  };

  // A tool tells RightPlace what is open in it, so that its tab can become a Resource.
  const { saveProjectToBytes, loaded: pictureLoaded, historyIndex: change, layerRevision } = editor;
  useEffect(() => {
    if (!toolMode) return;
    // An older RightPlace refuses it.
    const keep = (session: unknown) => void ctx.sdk.workspaces?.keepSession?.(session).catch(() => {});
    if (!filePath || !pictureLoaded) { keep(null); return; }
    let live = true;
    const timer = setTimeout(() => {
      void (async () => {
        // As it was opened, the picture is kept already; after a change its layers are kept too.
        if (change <= 0 && layerRevision === 0) {
          await sourceQueueRef.current;
          if (live) keep(sessionOfPicture(sessionId));
          return;
        }
        const project = await saveProjectToBytes(false);
        if (!project || !live) return;
        await persistImageSource(ctx, workKey(sessionId), { name: projectName(filePath), kind: "rpimg", dataBase64: bytesToBase64(project) });
        if (live) keep(sessionOfPicture(workKey(sessionId)));
      })().catch((error) => console.warn("[image-editor] What is open could not be kept for a Resource:", error));
    }, 1000);
    return () => { live = false; clearTimeout(timer); };
  }, [toolMode, ctx, sessionId, filePath, pictureLoaded, change, layerRevision, saveProjectToBytes]);

  // Bring a file chosen in the page (file input or a page drop) into the
  // Resource's folder. Used where the system picker or a desktop drop is not
  // available, such as the page opened in a web browser.
  const importChosenFile = useCallback(async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const imported = await adapter.importImage({ name: file.name, data: bytesToBase64(bytes) });
    await openFolderImage(imported.path);
  }, [adapter, openFolderImage]);

  const handleOpenDialog = useCallback(() => {
    setSaveNotice(null);
    if (folderMode) {
      void (async () => {
        try {
          let imported: ImportedImage | null;
          try {
            imported = await adapter.pickImage({});
          } catch (err) {
            if (!isPickerUnavailable(err)) throw err;
            const file = await chooseFileInPage(".rpimg,image/png,image/jpeg,image/gif,image/webp,image/bmp,image/tiff,image/x-icon");
            if (file) await importChosenFile(file);
            return;
          }
          if (imported) await openFolderImage(imported.path);
        } catch (err) {
          console.error("[image-editor] Could not bring the image in:", err);
          setSaveNotice(`Could not bring the image in: ${errorText(err)}`);
        }
      })();
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".rpimg,image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif,image/svg+xml";
    input.style.display = "none";
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      void (async () => {
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const dataBase64 = bytesToBase64(bytes);
          const selected = file.name;
          const ext = selected.split(".").pop()?.toLowerCase();
          if (ext === "rpimg") {
            try {
              await editor.loadProjectFromBytes(bytes);
              forgetOrigin();
              knownBase64Ref.current = { path: selected, data: dataBase64 };
              suppressLoadPathRef.current = selected;
              setFilePath(selected);
              setSelectionState(null);
              setActiveTool(null);
              void queueSourcePersist({ name: selected, kind: "rpimg", dataBase64 });
            } catch (err) {
              console.error("Failed to load .rpimg project:", err);
            }
          } else {
            openImage(selected, dataBase64);
          }
        } catch (err) {
          console.error("Failed to read the chosen image:", err);
        }
      })();
    });
    document.body.appendChild(input);
    input.click();
  }, [openImage, editor, setFilePath, setSelectionState, setActiveTool, queueSourcePersist, folderMode, adapter, openFolderImage, importChosenFile]);

  const [closeConfirmTarget, setCloseConfirmTarget] =
    useState<CloseConfirmTarget | null>(null);

  const confirmContentOverlayClose = useCallback(
    async (_id: string) => {
      setCloseConfirmTarget(null);
    },
    [],
  );

  const doCloseImage = useCallback(() => {
    setCloseConfirmTarget(null);
    editor.reset();
    knownBase64Ref.current = null;
    suppressLoadPathRef.current = null;
    setFilePath(null);
    setActiveTool(null);
    setCropRect(null);
    setLoadError(null);
    setSelectionState(null);
    selectDragRef.current = null;
    lassoPointsRef.current = [];
    polySelectPointsRef.current = [];
    forgetOrigin();
    void queueSourceClear();
    if (toolMode) void clearImageSource(ctx, workKey(sessionId)).catch(() => {});
    updateTabMeta(tabPath, { title: "Image Editor", dirty: false });
  }, [editor, setFilePath, setActiveTool, setSelectionState, tabPath, updateTabMeta, queueSourceClear, forgetOrigin]);

  const handleCloseImage = useCallback(() => {
    if (editor.isDirty) {
      setCloseConfirmTarget({ kind: "image" });
      return;
    }
    doCloseImage();
  }, [editor.isDirty, doCloseImage]);

  const writeToFileNow = useCallback(
    async (
      targetPath: string,
      suggestedName?: string,
      dialogFilters?: Array<{ name: string; extensions: string[] }>,
      auto = false,
    ): Promise<boolean> => {
      // Save As exports a copy; only Save goes back to the site.
      const site = suggestedName === undefined ? wpOrigin : null;
      const folderFile = suggestedName === undefined && !site && folderOrigin?.name === targetPath ? folderOrigin : null;
      if (folderFile && !canSaveOver(folderFile.name)) {
        setSaveNotice(`${folderFile.name} was not saved: the editor saves PNG, JPEG and WebP files.`);
        return false;
      }
      // Auto-save never replaces a file whose state here is not known.
      if (folderFile && auto && (folderFile.conflict || !folderFile.sha256)) return false;
      const opened = openedRef.current;
      const renderedRevision = editor.historyIndex;
      const ext = targetPath.split(".").pop()?.toLowerCase();

      let bytes: Uint8Array;
      if (ext === "rpimg") {
        // Save as .rpimg project (preserves layers + history)
        const projectBytes = await editor.saveProjectToBytes(true);
        if (!projectBytes) return false;
        bytes = new Uint8Array(projectBytes);
      } else {
        const format: "png" | "jpeg" | "webp" = ext === "webp" ? "webp" : (ext === "jpg" || ext === "jpeg") ? "jpeg" : "png";
        const blob = await editor.exportToBlob(format);
        if (!blob) return false;
        bytes = new Uint8Array(await blob.arrayBuffer());
      }

      const extension = ext || "png";
      // Save (not Save As) of a Resource's image writes its file in the folder.
      if (folderMode && !site && suggestedName === undefined && targetPath === filePath && !isOutsideFolder(targetPath)) {
        await adapter.saveImage({ path: targetPath, data: encodeBase64(bytes) });
        knownBase64Ref.current = null;
        editor.markSaved(renderedRevision);
        return true;
      }
      if (folderFile) {
        // The picture was taken from the editor while another image was being opened: it is not this file's.
        if (opened !== openedRef.current) return false;
        const data = encodeBase64(bytes);
        try {
          await adapter.writeFolderImage({
            hostUuid: folderFile.resourceId,
            folder: folderFile.folder,
            path: folderFile.path,
            dataBase64: data,
            // After a conflict the person saw, Save replaces the file.
            ...(folderFile.sha256 && !folderFile.conflict ? { expectedSha256: folderFile.sha256 } : {}),
          });
        } catch (err) {
          if (changedOnDisk(err)) {
            if (opened !== openedRef.current) return false;
            setFolderOrigin({ ...folderFile, conflict: true });
            setSaveNotice(`${folderFile.name} was changed or removed since you opened it, so it was not saved. Save again to replace it with yours.`);
            return false;
          }
          console.error("[image-editor] The folder's image was not saved:", err);
          setSaveNotice(`The image was not saved: ${errorText(err)}`);
          return false;
        }
        const sha256 = await sha256OfBase64(data);
        // Another image was opened meanwhile: the file is saved, and nothing here is about it any more.
        if (opened !== openedRef.current) return true;
        // Showing this tab again loads what was saved, not what was opened.
        void queueSourcePersist({ name: folderFile.name, kind: "image", dataBase64: data });
        setFolderOrigin({ ...folderFile, sha256, conflict: undefined });
        setSaveNotice("Saved to the folder.");
        editor.markSaved(renderedRevision);
        return true;
      }
      // A site's image goes back to the site; no file is written on this computer.
      if (toolMode && !site) {
        setSaveNotice("Saving files from the New Tab tool tab is not available in this local build. Add Image Editor to a project as an Applet to save to disk.");
        return false;
      }
      const saved = site ? { path: targetPath } : await adapter.saveImageWithDialog({
        defaultFileName: suggestedName ?? pathBasename(targetPath, "image"),
        filters: dialogFilters ?? [{ name: extension.toUpperCase(), extensions: [extension] }],
        data: Array.from(bytes),
      });
      if (!saved || typeof saved.path !== "string") return false;
      const savePath = saved.path;
      if (folderMode && !site) {
        // Save As exports a copy; the editor keeps working on the folder's image.
      } else if (savePath !== filePath) {
        knownBase64Ref.current = null;
        suppressLoadPathRef.current = savePath;
        setFilePath(savePath);
      } else {
        knownBase64Ref.current = null;
      }

      // WP-origin save-back: upload to WordPress + refresh media sync.
      if (site) {
        try {
          await adapter.replaceMedia({
            hostUuid: site.resourceId,
            attachmentId: site.attachmentId,
            filePath: savePath,
            dataBase64: encodeBase64(bytes),
          });
        } catch (err) {
          console.error("[image-editor] wp.replaceMedia failed:", err);
          setSaveNotice(`The image was not saved to the site: ${errorText(err)}`);
          return false;
        }
        try {
          await adapter.syncContent({
            hostUuid: site.resourceId,
            originTable: "wp_media",
          });
        } catch {
          console.warn("[image-editor] WordPress publish succeeded; content refresh remains pending.");
        }
        setSaveNotice("Saved to the site.");
      }

      editor.markSaved(renderedRevision);
      return true;
    },
    [editor, wpOrigin, folderOrigin, adapter, filePath, setFilePath, toolMode, folderMode, setSaveNotice, queueSourcePersist],
  );

  const writeToFile = useCallback((
    targetPath: string,
    opts?: { suggestedName?: string; filters?: Array<{ name: string; extensions: string[] }>; auto?: boolean },
  ): Promise<boolean> => {
    const run = () => writeToFileNow(targetPath, opts?.suggestedName, opts?.filters, opts?.auto);
    const task = saveQueueRef.current.then(run, run);
    saveQueueRef.current = task.then(() => undefined, () => undefined);
    return task;
  }, [writeToFileNow]);

  // ── Auto-save timer ─────────────────────────────────────────

  useEffect(() => {
    if (!autoSaveEnabled || !filePath || !editor.isDirty || !editor.loaded) return;
    // Don't auto-save while a tool is actively being used
    if (activeTool === "crop" || activeTool === "resize" || activeTool === "rotate") return;

    const timer = setInterval(async () => {
      try {
        const saved = await writeToFile(filePath, { auto: true });
        if (saved) setLastAutoSave(Date.now());
      } catch { /* silent fail */ }
    }, autoSaveIntervalSec * 1000);

    return () => clearInterval(timer);
  }, [autoSaveEnabled, filePath, editor.isDirty, editor.loaded, activeTool, writeToFile]);

  // Clear "Saved" flash after 2.5s
  useEffect(() => {
    if (lastAutoSave === 0) return;
    const timer = setTimeout(() => setLastAutoSave(0), 2500);
    return () => clearTimeout(timer);
  }, [lastAutoSave]);

  const handleSave = useCallback(async () => {
    if (!filePath || saving) return false;
    setSaving(true);
    updateTabMeta(tabPath, { loading: true });
    try {
      const saved = await writeToFile(filePath);
      if (saved) setLastAutoSave(Date.now());
      return saved;
    } catch (err) {
      console.error("[image-editor] Save failed:", err);
      return false;
    } finally {
      setSaving(false);
      updateTabMeta(tabPath, { loading: false });
    }
  }, [filePath, saving, writeToFile, tabPath, updateTabMeta]);

  const handleSaveAs = useCallback(async () => {
    const defaultName = pathBasename(filePath ?? "", "image").replace(/\.[^.]+$/, "");
    setSaving(true);
    updateTabMeta(tabPath, { loading: true });
    try {
      const saved = await writeToFile(filePath ?? "", {
        suggestedName: `${defaultName}_edited.png`,
        filters: [
          { name: "RightPlace Project", extensions: ["rpimg"] },
          { name: "PNG", extensions: ["png"] },
          { name: "JPEG", extensions: ["jpg", "jpeg"] },
          { name: "WebP", extensions: ["webp"] },
        ],
      });
      if (!saved) return;
      setLastAutoSave(Date.now());
    } catch (err) {
      console.error("[image-editor] Save As failed:", err);
    } finally {
      setSaving(false);
      updateTabMeta(tabPath, { loading: false });
    }
  }, [filePath, writeToFile, updateTabMeta]);

  // ── Drag & drop ───────────────────────────────────────────────

  useEffect(() => {
    if (!isTabActive) return;
    const sdk = ctx.sdk;
    const off = sdk.drops?.on((drop) => {
      void (async () => {
        try {
          if (folderMode) {
            const imported = await adapter.importDrop({ receiptId: drop.receiptId });
            if (imported) await openFolderImage(imported.path);
            return;
          }
          const claimed = await sdk.localFiles?.claimDrop(drop.receiptId);
          const paths = [...(claimed?.files ?? []), ...(claimed?.directories ?? [])];
          const p = paths.find((f) => isImageFile(f));
          if (p) openImage(p);
        } catch {
          /* a drop outside the page's scope is ignored */
        }
      })();
    });
    return () => off?.();
  }, [openImage, isTabActive, ctx, folderMode, adapter, openFolderImage]);

  useEffect(() => {
    if (!isTabActive || !folderMode || ctx.sdk.drops) return;
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      const file = Array.from(e.dataTransfer?.files ?? []).find((f) => isImageFile(f.name) || /\.rpimg$/i.test(f.name));
      if (!file) return;
      e.preventDefault();
      void importChosenFile(file).catch((err) => {
        console.error("[image-editor] Could not bring the image in:", err);
        setSaveNotice(`Could not bring the image in: ${errorText(err)}`);
      });
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [isTabActive, folderMode, ctx, importChosenFile]);

  // ── Wheel handler (zoom + pan) ────────────────────────────────

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      if (e.ctrlKey || e.metaKey) {
        // Pinch-zoom / Ctrl+scroll — dampened for trackpad
        const curZoom = zoomRef.current;
        const curPanX = panXRef.current;
        const curPanY = panYRef.current;
        const delta = -e.deltaY * 0.003;
        const newZoom = Math.max(0.05, Math.min(curZoom * (1 + delta), 32));
        const scale = newZoom / curZoom;
        const rawPanX = mx - (mx - curPanX) * scale;
        const rawPanY = my - (my - curPanY) * scale;
        const clamped = clampPan(rawPanX, rawPanY, newZoom);
        // Eagerly update refs so consecutive events in the same frame see latest values
        zoomRef.current = newZoom;
        panXRef.current = clamped.px;
        panYRef.current = clamped.py;
        setZoom(newZoom);
        setPanX(clamped.px);
        setPanY(clamped.py);
      } else {
        // Scroll = pan — dampen large deltas from mouse wheel
        const d = Math.abs(e.deltaX) > 50 || Math.abs(e.deltaY) > 50 ? 0.3 : 1;
        const rawPanX = panXRef.current - e.deltaX * d;
        const rawPanY = panYRef.current - e.deltaY * d;
        const clamped = clampPan(rawPanX, rawPanY, zoomRef.current);
        panXRef.current = clamped.px;
        panYRef.current = clamped.py;
        setPanX(clamped.px);
        setPanY(clamped.py);
      }
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.loaded]);

  // ── Tool toggle ───────────────────────────────────────────────

  const toggleTool = useCallback(
    (tool: ActiveTool) => {
      let shouldOpen = false;
      setActiveTool((prev) => {
        if (prev !== tool) shouldOpen = true;
        return prev === tool ? null : tool;
      });
      if (shouldOpen) {
        setRightPanelOpen(true);
      }
    },
    [setActiveTool, setRightPanelOpen],
  );

  // ── Shape style builder ───────────────────────────────────────

  const getShapeStyle = useCallback((): ShapeStyle => ({
    fillColor: shapeFill ? shapeFillColor : null,
    strokeColor: shapeStroke ? shapeStrokeColor : null,
    strokeWidth: shapeStrokeWidth,
    opacity: shapeOpacity,
  }), [shapeFill, shapeFillColor, shapeStroke, shapeStrokeColor, shapeStrokeWidth, shapeOpacity]);

  // Helper: clear overlay canvas
  const clearOverlay = useCallback(() => {
    const c = overlayCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, c.width, c.height);
  }, []);

  // Helper: commit pen path to active layer
  const commitPenPath = useCallback(() => {
    if (penAnchors.length < 2) { setPenAnchors([]); setPenClosed(false); return; }
    const stack = editor.layerStackRef.current;
    if (!stack) return;
    const layer = stack.getActiveLayer();
    if (!layer || layer.locked) return;
    const ctx = layer.canvas.getContext("2d")!;
    drawBezierPath(ctx, penAnchors, penClosed, getShapeStyle());
    stack.markDirty();
    editor.scheduleRender();
    setPenAnchors([]);
    setPenClosed(false);
    editor.drawEnd("Pen Path");
  }, [penAnchors, penClosed, getShapeStyle, editor]);

  // Side effects when activeTool changes (fires whether toggled from toolbar or widget accordion)
  const prevToolRef = useRef<ActiveTool>(null);
  useEffect(() => {
    const prev = prevToolRef.current;
    const next = activeTool;
    prevToolRef.current = next;
    if (prev === next) return;
    // Cleanup previous tool
    if (prev === "crop") { setCropRect(null); setCropAspect(null); }
    if (prev === "draw") { setPenAnchors([]); setPenClosed(false); clearOverlay(); }
    if (prev === "annotate") { annotDragRef.current = null; curvedArrowPointsRef.current = []; clearOverlay(); }
    if (prev === "text") {
      if (editingTextLayerId && editingTextData) {
        editor.updateTextLayer(editingTextLayerId, editingTextData, true);
        editor.commitTextEdit();
      }
      isNewTextLayerRef.current = false;
      editingTextBackupRef.current = null;
      setEditingTextLayerId(null);
      setEditingTextData(null);
    }
    if (prev === "select") { selectDragRef.current = null; lassoPointsRef.current = []; polySelectPointsRef.current = []; setSelectionState(null); }
    // Setup new tool
    if (next === "crop") { setCropRect(null); }
    if (next === "resize") {
      setResizeWStr(String(editor.dims.w));
      setResizeHStr(String(editor.dims.h));
      aspectRatioRef.current = editor.dims.w / editor.dims.h;
      originalDimsRef.current = { w: editor.dims.w, h: editor.dims.h };
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool, editor.dims, clearOverlay]);

  // ── Keyboard shortcuts ────────────────────────────────────────

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Paste image from clipboard as new layer
      if ((e.metaKey || e.ctrlKey) && e.key === "v") {
        e.preventDefault();
        (async () => {
          try {
            const items = await navigator.clipboard.read();
            for (const item of items) {
              const imageType = item.types.find((t) => t.startsWith("image/"));
              if (!imageType) continue;
              const blob = await item.getType(imageType);
              const url = URL.createObjectURL(blob);
              const img = new Image();
              img.src = url;
              await new Promise<void>((res) => { img.onload = () => res(); });
              const canvas = document.createElement("canvas");
              canvas.width = img.naturalWidth;
              canvas.height = img.naturalHeight;
              canvas.getContext("2d")!.drawImage(img, 0, 0);
              URL.revokeObjectURL(url);
              editor.addImageLayer(canvas, "Pasted Layer");
              break;
            }
          } catch { /* clipboard access denied or no image */ }
        })();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "z") {
        e.preventDefault();
        if (e.shiftKey) editor.redo();
        else editor.undo();
      }
      // Selection shortcuts
      if ((e.metaKey || e.ctrlKey) && e.key === "a" && activeTool === "select") {
        e.preventDefault();
        const mask = createRectSelection(editor.dims.w, editor.dims.h, 0, 0, editor.dims.w, editor.dims.h, 0);
        setSelectionState({ path: [], mask, width: editor.dims.w, height: editor.dims.h });
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "d" && selectionState) {
        e.preventDefault();
        setSelectionState(null);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "i" && selectionState?.mask) {
        e.preventDefault();
        const inv = invertSelection(selectionState.mask);
        setSelectionState({ ...selectionState, mask: inv });
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectionState?.mask && !(e.target as HTMLElement).matches("input,textarea,select")) {
        e.preventDefault();
        editor.deleteSelection(selectionState.mask, selectionState.width, selectionState.height);
        setSelectionState(null);
        return;
      }
      // Layer shortcuts
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        editor.addLayer();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === "g") {
        e.preventDefault();
        editor.addGroup();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "]") {
        e.preventDefault();
        const stack = editor.layerStackRef.current;
        if (stack && stack.activeLayerId) {
          const idx = stack.nodes.findIndex((n) => n.id === stack.activeLayerId);
          if (idx >= 0 && idx < stack.nodes.length - 1) editor.moveLayer(idx, idx + 1);
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "[") {
        e.preventDefault();
        const stack = editor.layerStackRef.current;
        if (stack && stack.activeLayerId) {
          const idx = stack.nodes.findIndex((n) => n.id === stack.activeLayerId);
          if (idx > 0) editor.moveLayer(idx, idx - 1);
        }
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && !selectionState && !(e.target as HTMLElement).matches("input,textarea,select")) {
        const stack = editor.layerStackRef.current;
        if (stack && stack.activeLayerId) {
          e.preventDefault();
          editor.deleteLayer(stack.activeLayerId);
          return;
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        toggleTool("export");
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (e.shiftKey) handleSaveAs();
        else handleSave();
      }
      if (e.key === " " && !e.repeat) {
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement).isContentEditable) return;
        e.preventDefault();
        spaceDownRef.current = true;
        setSpaceHeld(true);
      }
      if (e.key === "0" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        computeFitView();
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        setZoom((z) => Math.min(z * 1.25, 32));
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "-") {
        e.preventDefault();
        setZoom((z) => Math.max(z / 1.25, 0.05));
      }
      // Shortcut overlay toggle
      if (e.key === "?") {
        setShowShortcuts(s => !s);
        return;
      }
      // Tool shortcuts — only when no modifier keys and no focused input
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        switch (e.key.toLowerCase()) {
          case "a": toggleTool("adjustments"); break;
          case "c": toggleTool("crop"); break;
          case "r": toggleTool("resize"); break;
          case "b":
            setActiveTool("draw");
            setDrawSubTool("brush");
            setRightPanelOpen(true);
            break;
          case "e":
            setActiveTool("draw");
            setDrawSubTool("eraser");
            setRightPanelOpen(true);
            break;
          case "i": toggleTool("eyedropper"); break;
          case "h": toggleTool("history"); break;
          case "l": toggleTool("levels"); break;
          case "u": {
            // Cycle shape sub-tools
            const shapeTools: DrawSubTool[] = ["rectangle", "ellipse", "line", "polygon", "star"];
            setActiveTool("draw");
            setDrawSubTool((prev) => {
              const idx = shapeTools.indexOf(prev);
              return shapeTools[(idx + 1) % shapeTools.length];
            });
            setRightPanelOpen(true);
            break;
          }
          case "p":
            setActiveTool("draw");
            setDrawSubTool("pen");
            setRightPanelOpen(true);
            break;
          case "g":
            setActiveTool("draw");
            setDrawSubTool("gradient");
            setRightPanelOpen(true);
            break;
          case "k":
            setActiveTool("draw");
            setDrawSubTool("fill");
            setRightPanelOpen(true);
            break;
          case "n": toggleTool("annotate"); break;
          case "t": toggleTool("text"); break;
          case "s": toggleTool("select"); break;
          // case "j": toggleTool("ai"); break; // AI tool hidden until ready
          case "w": toggleTool("skew"); break;
          case "escape":
            if (showShortcuts) { setShowShortcuts(false); break; }
            // If pen tool has anchors, cancel pen path
            if (activeTool === "draw" && drawSubTool === "pen" && penAnchors.length > 0) {
              setPenAnchors([]);
              setPenClosed(false);
              break;
            }
            setActiveTool(null);
            break;
          case "enter":
            // Commit pen path
            if (activeTool === "draw" && drawSubTool === "pen" && penAnchors.length >= 2) {
              commitPenPath();
            }
            break;
        }
        // Bracket keys for brush size
        if (e.key === "[") {
          setBrushSize((s) => Math.max(1, s - 5));
        } else if (e.key === "]") {
          setBrushSize((s) => Math.min(100, s + 5));
        }
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === " ") {
        spaceDownRef.current = false;
        setSpaceHeld(false);
      }
    };
    window.addEventListener("keydown", handler);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", handler);
      window.removeEventListener("keyup", up);
    };
  }, [editor.undo, editor.redo, handleSave, handleSaveAs, computeFitView, toggleTool, showShortcuts, activeTool, drawSubTool, penAnchors, commitPenPath, setActiveTool, setDrawSubTool, selectionState, setSelectionState, editor.dims, editor.deleteSelection, editor.addLayer, editor.addGroup, editor.moveLayer, editor.deleteLayer, editor.layerStackRef]);

  // ── Preset click ──────────────────────────────────────────────

  const handlePresetClick = useCallback(
    (preset: (typeof FILTER_PRESETS)[number]) => {
      editor.setAdjustments({
        ...DEFAULT_ADJUSTMENTS,
        ...preset.adjustments,
      } as Adjustments);
    },
    [editor],
  );

  // ── Mouse → image coords ──────────────────────────────────────

  const mouseToImageRaw = useCallback(
    (e: React.MouseEvent): { x: number; y: number } | null => {
      const canvas = editor.displayRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const ix = (mx - panX) / zoom;
      const iy = (my - panY) / zoom;
      return { x: Math.round(ix), y: Math.round(iy) };
    },
    [zoom, panX, panY],
  );

  const mouseToImage = useCallback(
    (e: React.MouseEvent): { x: number; y: number } | null => {
      const p = mouseToImageRaw(e);
      if (!p) return null;
      if (p.x < 0 || p.y < 0 || p.x > editor.dims.w || p.y > editor.dims.h) return null;
      return p;
    },
    [mouseToImageRaw, editor.dims],
  );

  // ── Crop handle hit test ───────────────────────────────────────

  const getCropCorner = useCallback(
    (e: React.MouseEvent, rect: CropRect): { anchorX: number; anchorY: number } | null => {
      const canvas = editor.displayRef.current;
      if (!canvas) return null;
      const cr = canvas.getBoundingClientRect();
      const mx = e.clientX - cr.left;
      const my = e.clientY - cr.top;
      const corners = [
        { cx: rect.x, cy: rect.y, ax: rect.x + rect.w, ay: rect.y + rect.h },
        { cx: rect.x + rect.w, cy: rect.y, ax: rect.x, ay: rect.y + rect.h },
        { cx: rect.x, cy: rect.y + rect.h, ax: rect.x + rect.w, ay: rect.y },
        { cx: rect.x + rect.w, cy: rect.y + rect.h, ax: rect.x, ay: rect.y },
      ];
      for (const c of corners) {
        const sx = panX + c.cx * zoom;
        const sy = panY + c.cy * zoom;
        if (Math.hypot(mx - sx, my - sy) < 12) {
          return { anchorX: c.ax, anchorY: c.ay };
        }
      }
      return null;
    },
    [zoom, panX, panY],
  );

  const isInsideCropRect = useCallback(
    (pos: { x: number; y: number }, rect: CropRect): boolean => {
      return pos.x >= rect.x && pos.x <= rect.x + rect.w && pos.y >= rect.y && pos.y <= rect.y + rect.h;
    },
    [],
  );

  // ── Canvas mouse handlers ─────────────────────────────────────

  const handleCanvasMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (spaceDownRef.current || e.button === 1) {
        panDragRef.current = { startX: e.clientX, startY: e.clientY, startPanX: panX, startPanY: panY };
        setIsPanning(true);
        return;
      }

      const pos = mouseToImage(e);

      if (activeTool === "eyedropper") {
        if (pos) {
          const color = editor.sampleColor(pos.x, pos.y);
          setBrushColor(color);
          setSampledColor(color);
          navigator.clipboard.writeText(color).catch(() => {});
        }
        return;
      }

      if (activeTool === "crop") {
        const rawPos = mouseToImageRaw(e);
        if (cropRect) {
          const corner = getCropCorner(e, cropRect);
          if (corner) {
            cropDragRef.current = { type: "resize", anchorX: corner.anchorX, anchorY: corner.anchorY };
            return;
          }
          if (rawPos && isInsideCropRect(rawPos, cropRect)) {
            cropDragRef.current = { type: "move", offsetX: rawPos.x - cropRect.x, offsetY: rawPos.y - cropRect.y };
            return;
          }
        }
        if (rawPos) {
          cropDragRef.current = { type: "draw", startX: rawPos.x, startY: rawPos.y };
          setCropRect({ x: rawPos.x, y: rawPos.y, w: 0, h: 0 });
        }
      } else if (activeTool === "draw" && pos) {
        if (e.altKey) {
          const color = editor.sampleColor(pos.x, pos.y);
          setBrushColor(color);
          setSampledColor(color);
          return;
        }

        switch (drawSubTool) {
          case "brush": {
            isDrawingRef.current = true;
            editor.drawStart(pos.x, pos.y, brushColor, brushSize);
            scheduleRenderRef.current();
            break;
          }
          case "eraser": {
            isDrawingRef.current = true;
            editor.eraseStart(pos.x, pos.y, brushSize);
            scheduleRenderRef.current();
            break;
          }
          case "rectangle":
          case "ellipse":
          case "polygon":
          case "star": {
            shapeDragRef.current = { startX: pos.x, startY: pos.y };
            break;
          }
          case "line": {
            shapeDragRef.current = { startX: pos.x, startY: pos.y };
            break;
          }
          case "fill": {
            editor.doFloodFill(pos.x, pos.y, brushColor, fillTolerance);
            scheduleRenderRef.current();
            break;
          }
          case "gradient": {
            gradientDragRef.current = { startX: pos.x, startY: pos.y };
            break;
          }
          case "pen": {
            // Check if clicking first anchor to close
            if (penAnchors.length >= 3) {
              const firstAnchor = penAnchors[0];
              const dist = Math.hypot(pos.x - firstAnchor.x, pos.y - firstAnchor.y);
              if (dist < 8 / zoom) {
                setPenClosed(true);
                // Will commit on mouseUp
                penDragRef.current = null;
                // Immediately commit closed path
                const closedAnchors = [...penAnchors];
                const stack = editor.layerStackRef.current;
                if (stack) {
                  const layer = stack.getActiveLayer();
                  if (layer && !layer.locked) {
                    const ctx = layer.canvas.getContext("2d")!;
                    drawBezierPath(ctx, closedAnchors, true, getShapeStyle());
                    stack.markDirty();
                    scheduleRenderRef.current();
                    editor.drawEnd("Pen Path");
                  }
                }
                setPenAnchors([]);
                setPenClosed(false);
                return;
              }
            }
            // Add new anchor
            const newAnchor: BezierAnchor = { x: pos.x, y: pos.y };
            setPenAnchors((prev) => [...prev, newAnchor]);
            penDragRef.current = { anchorIdx: penAnchors.length };
            break;
          }
        }
      } else if (activeTool === "annotate" && pos) {
        switch (annotateSubTool) {
          case "arrow":
          case "rect-highlight":
          case "ellipse-highlight":
          case "blur-region":
          case "pixelate-region":
            annotDragRef.current = { startX: pos.x, startY: pos.y };
            break;
          case "curved-arrow":
            annotDragRef.current = { startX: pos.x, startY: pos.y };
            curvedArrowPointsRef.current = [{ x: pos.x, y: pos.y }];
            break;
          case "callout":
            annotDragRef.current = { startX: pos.x, startY: pos.y };
            break;
          case "freehand":
            isDrawingRef.current = true;
            editor.drawStart(pos.x, pos.y, annotateColor, annotateThickness);
            scheduleRenderRef.current();
            break;
          case "text-label": {
            const stack = editor.layerStackRef.current;
            if (stack) {
              const layer = stack.getActiveLayer();
              if (layer && !layer.locked) {
                const ctx = layer.canvas.getContext("2d")!;
                const fontSize = annotateThickness * 4;
                const padding = Math.max(4, Math.round(fontSize * 0.3));
                drawTextLabel(ctx, pos.x, pos.y, labelText, fontSize, annotateColor, "rgba(0,0,0,0.7)", padding);
                stack.markDirty();
                scheduleRenderRef.current();
                editor.drawEnd("Text Label");
              }
            }
            break;
          }
          case "numbered-marker": {
            const stack = editor.layerStackRef.current;
            if (stack) {
              const layer = stack.getActiveLayer();
              if (layer && !layer.locked) {
                const ctx = layer.canvas.getContext("2d")!;
                const markerSize = annotateThickness * 5;
                drawNumberedMarker(ctx, pos.x, pos.y, markerNumber, markerSize, annotateColor, "#ffffff");
                stack.markDirty();
                scheduleRenderRef.current();
                editor.drawEnd("Marker");
                setMarkerNumber((n) => n + 1);
              }
            }
            break;
          }
        }
      } else if (activeTool === "text" && pos) {
        // Commit current text edit if one is active
        if (editingTextLayerId && editingTextData) {
          editor.updateTextLayer(editingTextLayerId, editingTextData, true);
          editor.commitTextEdit();
          setEditingTextLayerId(null);
          setEditingTextData(null);
          editingTextBackupRef.current = null;
        }
        const stack = editor.layerStackRef.current;
        if (stack) {
          // Check if clicking an existing text layer (hit-test by position)
          const clickedTextLayer = [...stack.nodes].reverse().find((n) => {
            if (n.type !== "layer" || !n.textData) return false;
            const td = n.textData;
            const tx = td.x ?? 0;
            const ty = td.y ?? 0;
            const tw = td.maxWidth ?? 300;
            const th = td.fontSize * td.lineHeight * (td.text.split("\n").length || 1) + 8;
            return pos.x >= tx && pos.x <= tx + tw && pos.y >= ty && pos.y <= ty + th;
          });
          if (clickedTextLayer && clickedTextLayer.type === "layer") {
            isNewTextLayerRef.current = false;
            enterTextEditMode(clickedTextLayer.id);
          } else {
            // Create new text layer at click position
            const td: TextLayerData = {
              text: textInput,
              fontFamily: textFont,
              fontSize: textSize,
              fontWeight: textWeight,
              fontStyle: textStyle,
              color: textColor,
              strokeColor: textStroke ? textStrokeColor : null,
              strokeWidth: textStrokeWidth,
              shadowOffsetX: textShadow ? textShadowX : 0,
              shadowOffsetY: textShadow ? textShadowY : 0,
              shadowBlur: textShadow ? textShadowBlur : 0,
              shadowColor: textShadowColor,
              alignment: textAlign,
              letterSpacing: textLetterSpacing,
              lineHeight: textLineHeight,
              maxWidth: null,
              x: Math.round(pos.x),
              y: Math.round(pos.y),
            };
            editor.addTextLayer(textInput, td);
            isNewTextLayerRef.current = true;
            const newStack = editor.layerStackRef.current;
            if (newStack?.activeLayerId) enterTextEditMode(newStack.activeLayerId);
          }
        }
      } else if (activeTool === "select" && pos) {
        switch (selectSubTool) {
          case "rectangular":
          case "elliptical":
            selectDragRef.current = { startX: pos.x, startY: pos.y };
            break;
          case "lasso":
            lassoPointsRef.current = [{ x: pos.x, y: pos.y }];
            break;
          case "polygonal":
            // First click starts, double-click or click near first point closes
            if (polySelectPointsRef.current.length >= 3) {
              const first = polySelectPointsRef.current[0];
              if (Math.hypot(pos.x - first.x, pos.y - first.y) < 8 / zoom) {
                // Close polygon
                const savedPolyPoints = [...polySelectPointsRef.current];
                polySelectPointsRef.current = [];
                setSelectionProcessing(true);
                setTimeout(() => {
                  const mask = createPolygonSelection(editor.dims.w, editor.dims.h, savedPolyPoints, featherRadius);
                  const newMask = selectionState?.mask
                    ? combineSelections(selectionState.mask, mask, selectMode)
                    : mask;
                  setSelectionState({ path: savedPolyPoints, mask: newMask, width: editor.dims.w, height: editor.dims.h });
                  setSelectionProcessing(false);
                }, 0);
                break;
              }
            }
            polySelectPointsRef.current.push({ x: pos.x, y: pos.y });
            break;
          case "magic-wand": {
            const stack = editor.layerStackRef.current;
            if (stack) {
              const composite = stack.composite();
              const ctx = composite.getContext("2d")!;
              const imgData = ctx.getImageData(0, 0, composite.width, composite.height);
              setSelectionProcessing(true);
              setTimeout(() => {
                const mask = createMagicWandSelection(imgData, pos.x, pos.y, wandTolerance, featherRadius);
                const newMask = selectionState?.mask
                  ? combineSelections(selectionState.mask, mask, selectMode)
                  : mask;
                setSelectionState({ path: [], mask: newMask, width: editor.dims.w, height: editor.dims.h });
                setSelectionProcessing(false);
              }, 0);
            }
            break;
          }
        }
      }
    },
    [activeTool, drawSubTool, mouseToImage, mouseToImageRaw, editor, brushColor, brushSize, panX, panY, cropRect, getCropCorner, isInsideCropRect, fillTolerance, penAnchors, zoom, getShapeStyle, annotateSubTool, annotateColor, annotateThickness, labelText, markerNumber, textInput, textFont, textSize, textWeight, textStyle, textColor, textStroke, textStrokeColor, textStrokeWidth, textShadow, textShadowX, textShadowY, textShadowBlur, textShadowColor, textAlign, textLetterSpacing, textLineHeight, editingTextLayerId, editingTextData, enterTextEditMode, selectSubTool, selectionState, selectMode, featherRadius, wandTolerance, setSelectionState],
  );

  const handleCanvasMouseMove = useCallback(
    (e: React.MouseEvent) => {
      // Track cursor screen position for brush cursor (ref — no re-render)
      const container = containerRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        cursorScreenRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      }

      if (panDragRef.current) {
        const dx = e.clientX - panDragRef.current.startX;
        const dy = e.clientY - panDragRef.current.startY;
        const clamped = clampPan(
          panDragRef.current.startPanX + dx,
          panDragRef.current.startPanY + dy,
          zoomRef.current,
        );
        setPanX(clamped.px);
        setPanY(clamped.py);
        return;
      }

      // Crop uses unclamped coords so the selection can extend outside the image
      if (activeTool === "crop" && cropDragRef.current) {
        const rawPos = mouseToImageRaw(e);
        if (!rawPos) return;
        const mode = cropDragRef.current;
        if (mode.type === "draw") {
          let w = Math.abs(rawPos.x - mode.startX);
          let h = Math.abs(rawPos.y - mode.startY);
          const effectiveAspect = cropAspect ?? (e.shiftKey ? 1 : null);
          if (effectiveAspect && w > 0 && h > 0) {
            if (w / h > effectiveAspect) w = h * effectiveAspect;
            else h = w / effectiveAspect;
          }
          setCropRect({
            x: rawPos.x < mode.startX ? mode.startX - w : mode.startX,
            y: rawPos.y < mode.startY ? mode.startY - h : mode.startY,
            w,
            h,
          });
        } else if (mode.type === "move" && cropRect) {
          let nx = rawPos.x - mode.offsetX;
          let ny = rawPos.y - mode.offsetY;
          nx = Math.max(0, Math.min(nx, editor.dims.w - cropRect.w));
          ny = Math.max(0, Math.min(ny, editor.dims.h - cropRect.h));
          setCropRect({ ...cropRect, x: nx, y: ny });
        } else if (mode.type === "resize") {
          let w = Math.abs(rawPos.x - mode.anchorX);
          let h = Math.abs(rawPos.y - mode.anchorY);
          const effectiveAspect = cropAspect ?? (e.shiftKey ? 1 : null);
          if (effectiveAspect && w > 0 && h > 0) {
            if (w / h > effectiveAspect) w = h * effectiveAspect;
            else h = w / effectiveAspect;
          }
          setCropRect({
            x: rawPos.x < mode.anchorX ? mode.anchorX - w : mode.anchorX,
            y: rawPos.y < mode.anchorY ? mode.anchorY - h : mode.anchorY,
            w,
            h,
          });
        }
        return;
      }

      const pos = mouseToImage(e);

      if (activeTool === "draw") {
        // Pen: track mouse for preview line (ref — no re-render)
        if (drawSubTool === "pen" && pos) {
          penMousePosRef.current = pos;
        }

        // Pen drag: update handles
        if (drawSubTool === "pen" && penDragRef.current && pos) {
          const idx = penDragRef.current.anchorIdx;
          setPenAnchors((prev) => {
            const updated = [...prev];
            const a = updated[idx];
            if (!a) return prev;
            const dx = pos.x - a.x;
            const dy = pos.y - a.y;
            updated[idx] = {
              ...a,
              handleOut: { x: a.x + dx, y: a.y + dy },
              handleIn: { x: a.x - dx, y: a.y - dy },
            };
            return updated;
          });
          return;
        }

        // Brush / eraser drawing
        if (isDrawingRef.current && pos) {
          if (drawSubTool === "eraser") {
            editor.eraseTo(pos.x, pos.y, brushSize);
          } else {
            editor.drawTo(pos.x, pos.y, brushColor, brushSize);
          }
          scheduleRenderRef.current();
          return;
        }

        // Shape preview on overlay
        if (shapeDragRef.current && pos) {
          const overlay = overlayCanvasRef.current;
          if (!overlay) return;
          const dpr = window.devicePixelRatio || 1;
          const ctx = overlay.getContext("2d")!;
          ctx.clearRect(0, 0, overlay.width, overlay.height);
          ctx.save();
          ctx.scale(dpr, dpr);

          const { startX, startY } = shapeDragRef.current;
          const style = getShapeStyle();

          if (drawSubTool === "rectangle") {
            let w = pos.x - startX;
            let h = pos.y - startY;
            if (e.shiftKey) { const s = Math.min(Math.abs(w), Math.abs(h)); w = Math.sign(w) * s; h = Math.sign(h) * s; }
            const sx = panX + Math.min(startX, startX + w) * zoom;
            const sy = panY + Math.min(startY, startY + h) * zoom;
            drawRectangle(ctx, sx, sy, Math.abs(w) * zoom, Math.abs(h) * zoom, rectCornerRadius * zoom, style);
          } else if (drawSubTool === "ellipse") {
            let w = pos.x - startX;
            let h = pos.y - startY;
            if (e.shiftKey) { const s = Math.min(Math.abs(w), Math.abs(h)); w = Math.sign(w) * s; h = Math.sign(h) * s; }
            const cx = panX + ((startX + startX + w) / 2) * zoom;
            const cy = panY + ((startY + startY + h) / 2) * zoom;
            drawEllipse(ctx, cx, cy, (Math.abs(w) / 2) * zoom, (Math.abs(h) / 2) * zoom, style);
          } else if (drawSubTool === "line") {
            let endX = pos.x, endY = pos.y;
            if (e.shiftKey) {
              const angle = Math.atan2(endY - startY, endX - startX);
              const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
              const dist = Math.hypot(endX - startX, endY - startY);
              endX = startX + dist * Math.cos(snapped);
              endY = startY + dist * Math.sin(snapped);
            }
            drawLineShape(
              ctx,
              panX + startX * zoom, panY + startY * zoom,
              panX + endX * zoom, panY + endY * zoom,
              brushColor, brushSize * zoom, shapeOpacity, lineCap,
            );
          } else if (drawSubTool === "polygon") {
            const radius = Math.hypot(pos.x - startX, pos.y - startY);
            let rotation = Math.atan2(pos.y - startY, pos.x - startX);
            if (e.shiftKey) rotation = Math.round(rotation / (Math.PI / 12)) * (Math.PI / 12);
            drawPolygon(ctx, panX + startX * zoom, panY + startY * zoom, radius * zoom, polygonSides, rotation, style);
          } else if (drawSubTool === "star") {
            const radius = Math.hypot(pos.x - startX, pos.y - startY);
            let rotation = Math.atan2(pos.y - startY, pos.x - startX);
            if (e.shiftKey) rotation = Math.round(rotation / (Math.PI / 12)) * (Math.PI / 12);
            drawStar(ctx, panX + startX * zoom, panY + startY * zoom, radius * zoom, starPoints, starInnerRatio, rotation, style);
          }

          ctx.restore();
          return;
        }

        // Gradient preview on overlay (continued below)
        if (gradientDragRef.current && pos) {
          const overlay = overlayCanvasRef.current;
          if (!overlay) return;
          const dpr = window.devicePixelRatio || 1;
          const ctx = overlay.getContext("2d")!;
          ctx.clearRect(0, 0, overlay.width, overlay.height);
          ctx.save();
          ctx.scale(dpr, dpr);

          const { startX, startY } = gradientDragRef.current;
          const sx = panX + startX * zoom;
          const sy = panY + startY * zoom;
          const ex = panX + pos.x * zoom;
          const ey = panY + pos.y * zoom;

          // Preview gradient on overlay (full canvas area)
          const cw = overlay.width / dpr;
          const ch = overlay.height / dpr;
          drawGradient(ctx, sx, sy, ex, ey, gradientType, gradientStartColor, gradientEndColor, shapeOpacity, cw, ch);

          // Dotted line showing gradient axis
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = "rgba(255,255,255,0.6)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.restore();
          return;
        }
      } else if (activeTool === "annotate") {
        // Freehand drawing (annotate)
        if (isDrawingRef.current && annotateSubTool === "freehand" && pos) {
          editor.drawTo(pos.x, pos.y, annotateColor, annotateThickness);
          scheduleRenderRef.current();
          return;
        }
        // Curved arrow — collect points
        if (annotateSubTool === "curved-arrow" && annotDragRef.current && pos) {
          curvedArrowPointsRef.current.push({ x: pos.x, y: pos.y });
        }
        // Annotation drag preview on overlay
        if (annotDragRef.current && pos) {
          const overlay = overlayCanvasRef.current;
          if (overlay) {
            const dpr = window.devicePixelRatio || 1;
            const ctx = overlay.getContext("2d")!;
            ctx.clearRect(0, 0, overlay.width, overlay.height);
            ctx.save();
            ctx.scale(dpr, dpr);
            const { startX, startY } = annotDragRef.current;
            const sx = panX + startX * zoom;
            const sy = panY + startY * zoom;
            const ex = panX + pos.x * zoom;
            const ey = panY + pos.y * zoom;

            if (annotateSubTool === "arrow") {
              drawArrow(ctx, sx, sy, ex, ey, annotateColor, annotateThickness, arrowHeadSize, annotateOpacity);
            } else if (annotateSubTool === "rect-highlight") {
              drawHighlightRect(ctx, Math.min(sx, ex), Math.min(sy, ey), Math.abs(ex - sx), Math.abs(ey - sy), annotateColor, annotateOpacity * 0.4);
            } else if (annotateSubTool === "ellipse-highlight") {
              drawHighlightEllipse(ctx, (sx + ex) / 2, (sy + ey) / 2, Math.abs(ex - sx) / 2, Math.abs(ey - sy) / 2, annotateColor, annotateOpacity * 0.4);
            } else if (annotateSubTool === "callout") {
              const boxW = Math.max(60, Math.abs(ex - sx));
              const boxH = Math.max(30, Math.abs(ey - sy));
              const fontSize = Math.round(Math.max(10, boxH * 0.35));
              const cornerRadius = Math.max(4, Math.round(Math.min(boxW, boxH) * 0.08));
              drawCalloutBox(ctx, { x: ex - boxW / 2, y: ey - boxH / 2, w: boxW, h: boxH }, sx, sy, calloutText, {
                fillColor: "#ffffff", borderColor: annotateColor, textColor: "#000000", fontSize, cornerRadius, opacity: annotateOpacity,
              });
            } else if (annotateSubTool === "curved-arrow") {
              const pts = curvedArrowPointsRef.current;
              if (pts.length >= 2) {
                const screenPts = pts.map(p => ({ x: panX + p.x * zoom, y: panY + p.y * zoom }));
                drawCurvedArrow(ctx, screenPts, annotateColor, annotateThickness, arrowHeadSize, annotateOpacity);
              }
            } else if (annotateSubTool === "blur-region" || annotateSubTool === "pixelate-region") {
              // Preview rectangle outline
              ctx.strokeStyle = "rgba(255,255,255,0.6)";
              ctx.lineWidth = 1;
              ctx.setLineDash([4, 4]);
              ctx.strokeRect(Math.min(sx, ex), Math.min(sy, ey), Math.abs(ex - sx), Math.abs(ey - sy));
              ctx.setLineDash([]);
            }
            ctx.restore();
          }
        }
      } else if (activeTool === "select") {
        // Selection drag preview on overlay
        if (selectDragRef.current && pos) {
          const overlay = overlayCanvasRef.current;
          if (overlay) {
            const dpr = window.devicePixelRatio || 1;
            const ctx = overlay.getContext("2d")!;
            ctx.clearRect(0, 0, overlay.width, overlay.height);
            ctx.save();
            ctx.scale(dpr, dpr);
            const { startX, startY } = selectDragRef.current;
            const sx = panX + startX * zoom;
            const sy = panY + startY * zoom;
            const ex = panX + pos.x * zoom;
            const ey = panY + pos.y * zoom;

            ctx.strokeStyle = "rgba(255,255,255,0.8)";
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            if (selectSubTool === "rectangular") {
              ctx.strokeRect(Math.min(sx, ex), Math.min(sy, ey), Math.abs(ex - sx), Math.abs(ey - sy));
            } else if (selectSubTool === "elliptical") {
              ctx.beginPath();
              ctx.ellipse((sx + ex) / 2, (sy + ey) / 2, Math.abs(ex - sx) / 2, Math.abs(ey - sy) / 2, 0, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.setLineDash([]);
            ctx.restore();
          }
        }
        // Lasso — collect points
        if (selectSubTool === "lasso" && lassoPointsRef.current.length > 0 && pos) {
          const last = lassoPointsRef.current[lassoPointsRef.current.length - 1];
          const dx = pos.x - last.x;
          const dy = pos.y - last.y;
          if (dx * dx + dy * dy >= 4) {
            lassoPointsRef.current.push({ x: pos.x, y: pos.y });
          }
        }
      }
    },
    [activeTool, drawSubTool, mouseToImage, mouseToImageRaw, editor, brushColor, brushSize, cropRect, cropAspect, zoom, panX, panY, getShapeStyle, rectCornerRadius, polygonSides, starPoints, starInnerRatio, shapeOpacity, lineCap, gradientType, gradientStartColor, gradientEndColor, annotateSubTool, annotateColor, annotateThickness, annotateOpacity, arrowHeadSize, calloutText, selectSubTool],
  );

  const handleCanvasMouseUp = useCallback(
    (e: React.MouseEvent) => {
      if (panDragRef.current) {
        panDragRef.current = null;
        setIsPanning(false);
        return;
      }
      cropDragRef.current = null;

      // Pen drag end (handle creation)
      if (penDragRef.current) {
        penDragRef.current = null;
        return;
      }

      if (isDrawingRef.current) {
        if (drawSubTool === "eraser") {
          editor.eraseEnd();
        } else {
          editor.drawEnd(activeTool === "annotate" ? "Freehand" : "Brush");
        }
        isDrawingRef.current = false;
        return;
      }

      // Shape commit
      if (shapeDragRef.current && activeTool === "draw") {
        const pos = mouseToImage(e);
        if (pos) {
          const stack = editor.layerStackRef.current;
          if (stack) {
            const layer = stack.getActiveLayer();
            if (layer && !layer.locked) {
              const ctx = layer.canvas.getContext("2d")!;
              const { startX, startY } = shapeDragRef.current;
              const style = getShapeStyle();

              const SHAPE_LABELS: Record<string, string> = {
                rectangle: "Rectangle",
                ellipse: "Ellipse",
                line: "Line",
                polygon: "Polygon",
                star: "Star",
              };

              if (drawSubTool === "rectangle") {
                let w = pos.x - startX;
                let h = pos.y - startY;
                if (e.shiftKey) { const s = Math.min(Math.abs(w), Math.abs(h)); w = Math.sign(w) * s; h = Math.sign(h) * s; }
                drawRectangle(ctx, Math.min(startX, startX + w), Math.min(startY, startY + h), Math.abs(w), Math.abs(h), rectCornerRadius, style);
              } else if (drawSubTool === "ellipse") {
                let w = pos.x - startX;
                let h = pos.y - startY;
                if (e.shiftKey) { const s = Math.min(Math.abs(w), Math.abs(h)); w = Math.sign(w) * s; h = Math.sign(h) * s; }
                drawEllipse(ctx, (startX + startX + w) / 2, (startY + startY + h) / 2, Math.abs(w) / 2, Math.abs(h) / 2, style);
              } else if (drawSubTool === "line") {
                let endX = pos.x, endY = pos.y;
                if (e.shiftKey) {
                  const angle = Math.atan2(endY - startY, endX - startX);
                  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
                  const dist = Math.hypot(endX - startX, endY - startY);
                  endX = startX + dist * Math.cos(snapped);
                  endY = startY + dist * Math.sin(snapped);
                }
                drawLineShape(ctx, startX, startY, endX, endY, brushColor, brushSize, shapeOpacity, lineCap);
              } else if (drawSubTool === "polygon") {
                const radius = Math.hypot(pos.x - startX, pos.y - startY);
                let rotation = Math.atan2(pos.y - startY, pos.x - startX);
                if (e.shiftKey) rotation = Math.round(rotation / (Math.PI / 12)) * (Math.PI / 12);
                drawPolygon(ctx, startX, startY, radius, polygonSides, rotation, style);
              } else if (drawSubTool === "star") {
                const radius = Math.hypot(pos.x - startX, pos.y - startY);
                let rotation = Math.atan2(pos.y - startY, pos.x - startX);
                if (e.shiftKey) rotation = Math.round(rotation / (Math.PI / 12)) * (Math.PI / 12);
                drawStar(ctx, startX, startY, radius, starPoints, starInnerRatio, rotation, style);
              }

              stack.markDirty();
              scheduleRenderRef.current();
              editor.drawEnd(SHAPE_LABELS[drawSubTool] ?? "Shape");
            }
          }
        }
        shapeDragRef.current = null;
        clearOverlay();
        return;
      }

      // Annotation commit
      if (annotDragRef.current && activeTool === "annotate") {
        const pos = mouseToImage(e);
        if (pos) {
          const stack = editor.layerStackRef.current;
          if (stack) {
            const layer = stack.getActiveLayer();
            if (layer && !layer.locked) {
              const ctx = layer.canvas.getContext("2d")!;
              const { startX, startY } = annotDragRef.current;

              if (annotateSubTool === "arrow") {
                drawArrow(ctx, startX, startY, pos.x, pos.y, annotateColor, annotateThickness, arrowHeadSize, annotateOpacity);
                stack.markDirty();
                scheduleRenderRef.current();
                editor.drawEnd("Arrow");
              } else if (annotateSubTool === "curved-arrow") {
                const pts = curvedArrowPointsRef.current;
                if (pts.length >= 2) {
                  drawCurvedArrow(ctx, pts, annotateColor, annotateThickness, arrowHeadSize, annotateOpacity);
                  stack.markDirty();
                  scheduleRenderRef.current();
                  editor.drawEnd("Curved Arrow");
                }
                curvedArrowPointsRef.current = [];
              } else if (annotateSubTool === "callout") {
                const boxW = Math.max(60, Math.abs(pos.x - startX));
                const boxH = Math.max(30, Math.abs(pos.y - startY));
                const fontSize = Math.round(Math.max(10, boxH * 0.35));
                const cornerRadius = Math.max(4, Math.round(Math.min(boxW, boxH) * 0.08));
                drawCalloutBox(ctx, { x: pos.x - boxW / 2, y: pos.y - boxH / 2, w: boxW, h: boxH }, startX, startY, calloutText, {
                  fillColor: "#ffffff", borderColor: annotateColor, textColor: "#000000", fontSize, cornerRadius, opacity: annotateOpacity,
                });
                stack.markDirty();
                scheduleRenderRef.current();
                editor.drawEnd("Callout");
              } else if (annotateSubTool === "rect-highlight") {
                const rx = Math.min(startX, pos.x);
                const ry = Math.min(startY, pos.y);
                drawHighlightRect(ctx, rx, ry, Math.abs(pos.x - startX), Math.abs(pos.y - startY), annotateColor, annotateOpacity * 0.4);
                stack.markDirty();
                scheduleRenderRef.current();
                editor.drawEnd("Highlight");
              } else if (annotateSubTool === "ellipse-highlight") {
                drawHighlightEllipse(ctx, (startX + pos.x) / 2, (startY + pos.y) / 2, Math.abs(pos.x - startX) / 2, Math.abs(pos.y - startY) / 2, annotateColor, annotateOpacity * 0.4);
                stack.markDirty();
                scheduleRenderRef.current();
                editor.drawEnd("Highlight");
              } else if (annotateSubTool === "blur-region" || annotateSubTool === "pixelate-region") {
                const rx = Math.max(0, Math.round(Math.min(startX, pos.x)));
                const ry = Math.max(0, Math.round(Math.min(startY, pos.y)));
                const rw = Math.min(Math.round(Math.abs(pos.x - startX)), layer.canvas.width - rx);
                const rh = Math.min(Math.round(Math.abs(pos.y - startY)), layer.canvas.height - ry);
                if (rw > 0 && rh > 0) {
                  // Read from the composite (what the user sees) so blur/pixelate
                  // works even when the active layer is empty/transparent.
                  const composite = stack.composite();
                  const compCtx = composite.getContext("2d")!;
                  const imgData = compCtx.getImageData(rx, ry, rw, rh);
                  if (annotateSubTool === "blur-region") {
                    applyBoxBlur(imgData, blurStrength, rw);
                  } else {
                    applyPixelate(imgData, pixelateSize);
                  }
                  ctx.putImageData(imgData, rx, ry);
                  stack.markDirty();
                  scheduleRenderRef.current();
                  editor.drawEnd(annotateSubTool === "blur-region" ? "Blur Region" : "Pixelate Region");
                }
              }
            }
          }
        }
        annotDragRef.current = null;
        clearOverlay();
        return;
      }

      // Selection commit
      if (selectDragRef.current && activeTool === "select") {
        const pos = mouseToImage(e);
        if (pos) {
          const { startX, startY } = selectDragRef.current;
          setSelectionProcessing(true);
          setTimeout(() => {
            let mask: Uint8Array;
            if (selectSubTool === "rectangular") {
              const rx = Math.min(startX, pos.x);
              const ry = Math.min(startY, pos.y);
              mask = createRectSelection(editor.dims.w, editor.dims.h, rx, ry, Math.abs(pos.x - startX), Math.abs(pos.y - startY), featherRadius);
            } else {
              const cx = (startX + pos.x) / 2;
              const cy = (startY + pos.y) / 2;
              mask = createEllipseSelection(editor.dims.w, editor.dims.h, cx, cy, Math.abs(pos.x - startX) / 2, Math.abs(pos.y - startY) / 2, featherRadius);
            }
            const newMask = selectionState?.mask
              ? combineSelections(selectionState.mask, mask, selectMode)
              : mask;
            setSelectionState({ path: [], mask: newMask, width: editor.dims.w, height: editor.dims.h });
            setSelectionProcessing(false);
          }, 0);
        }
        selectDragRef.current = null;
        clearOverlay();
        return;
      }

      // Lasso commit
      if (activeTool === "select" && selectSubTool === "lasso" && lassoPointsRef.current.length >= 3) {
        const savedPoints = [...lassoPointsRef.current];
        lassoPointsRef.current = [];
        setSelectionProcessing(true);
        setTimeout(() => {
          const mask = createPolygonSelection(editor.dims.w, editor.dims.h, savedPoints, featherRadius);
          const newMask = selectionState?.mask
            ? combineSelections(selectionState.mask, mask, selectMode)
            : mask;
          setSelectionState({ path: savedPoints, mask: newMask, width: editor.dims.w, height: editor.dims.h });
          setSelectionProcessing(false);
        }, 0);
        return;
      }

      // Gradient commit
      if (gradientDragRef.current && activeTool === "draw") {
        const pos = mouseToImage(e);
        if (pos) {
          const stack = editor.layerStackRef.current;
          if (stack) {
            const layer = stack.getActiveLayer();
            if (layer && !layer.locked) {
              const ctx = layer.canvas.getContext("2d")!;
              const { startX, startY } = gradientDragRef.current;
              drawGradient(ctx, startX, startY, pos.x, pos.y, gradientType, gradientStartColor, gradientEndColor, shapeOpacity, layer.canvas.width, layer.canvas.height);
              stack.markDirty();
              scheduleRenderRef.current();
              editor.drawEnd("Gradient");
            }
          }
        }
        gradientDragRef.current = null;
        clearOverlay();
        return;
      }
    },
    [activeTool, drawSubTool, editor, mouseToImage, getShapeStyle, rectCornerRadius, brushColor, brushSize, shapeOpacity, lineCap, polygonSides, starPoints, starInnerRatio, gradientType, gradientStartColor, gradientEndColor, clearOverlay, annotateSubTool, annotateColor, annotateThickness, annotateOpacity, arrowHeadSize, calloutText, blurStrength, pixelateSize, selectSubTool, selectionState, selectMode, featherRadius, setSelectionState],
  );

  // ── Crop apply / cancel ───────────────────────────────────────

  const handleAddGuide = useCallback((g: { axis: "h" | "v"; position: number }) => {
    setGuides(prev => [...prev, g]);
  }, []);

  const handleLayerBlendModeChange = useCallback((id: string, m: BlendMode) => {
    editor.setLayerBlendMode(id, m);
  }, [editor]);

  const handleApplyCrop = useCallback(() => {
    if (cropRect && cropRect.w > 0 && cropRect.h > 0) {
      editor.applyCrop(cropRect);
    }
    setCropRect(null);
    setCropAspect(null);
    setActiveTool(null);
  }, [cropRect, editor]);

  const handleCancelCrop = useCallback(() => {
    setCropRect(null);
    setCropAspect(null);
    setActiveTool(null);
  }, []);

  /** When the user picks a new aspect ratio, snap the existing crop rect. */
  const handleCropAspectChange = useCallback((aspect: number | null) => {
    setCropAspect(aspect);
    if (!aspect || !cropRect || cropRect.w <= 0 || cropRect.h <= 0) return;

    const imgW = editor.dims.w;
    const imgH = editor.dims.h;

    // Keep the centre of the current crop rect
    const cx = cropRect.x + cropRect.w / 2;
    const cy = cropRect.y + cropRect.h / 2;

    // Fit within the current rect's largest dimension, respecting ratio
    let nw: number;
    let nh: number;
    if (cropRect.w / cropRect.h > aspect) {
      // current rect is wider than new ratio → shrink width
      nh = cropRect.h;
      nw = nh * aspect;
    } else {
      // current rect is taller → shrink height
      nw = cropRect.w;
      nh = nw / aspect;
    }

    // Clamp to image bounds
    nw = Math.min(nw, imgW);
    nh = Math.min(nh, imgH);
    // Re-enforce ratio after clamping
    if (nw / nh > aspect) nw = nh * aspect;
    else nh = nw / aspect;

    let nx = cx - nw / 2;
    let ny = cy - nh / 2;
    // Shift into bounds if needed
    if (nx < 0) nx = 0;
    if (ny < 0) ny = 0;
    if (nx + nw > imgW) nx = imgW - nw;
    if (ny + nh > imgH) ny = imgH - nh;

    setCropRect({ x: nx, y: ny, w: nw, h: nh });
  }, [cropRect, editor.dims]);

  // ── Resize helpers ────────────────────────────────────────────

  const handleResizeW = useCallback(
    (raw: string) => {
      setResizeWStr(raw);
      const w = parseInt(raw, 10);
      if (!isNaN(w) && w > 0 && lockAspect) {
        setResizeHStr(String(Math.round(w / aspectRatioRef.current)));
      }
    },
    [lockAspect],
  );

  const handleResizeH = useCallback(
    (raw: string) => {
      setResizeHStr(raw);
      const h = parseInt(raw, 10);
      if (!isNaN(h) && h > 0 && lockAspect) {
        setResizeWStr(String(Math.round(h * aspectRatioRef.current)));
      }
    },
    [lockAspect],
  );

  const handleResizePercent = useCallback(
    (pct: number) => {
      const orig = originalDimsRef.current;
      const nw = Math.round(orig.w * pct / 100);
      const nh = Math.round(orig.h * pct / 100);
      if (nw > 0 && nh > 0) {
        setResizeWStr(String(nw));
        setResizeHStr(String(nh));
      }
    },
    [],
  );

  const handleResizePreset = useCallback(
    (w: number, h: number) => {
      setResizeWStr(String(w));
      setResizeHStr(String(h));
      aspectRatioRef.current = w / h;
    },
    [],
  );

  const handleApplyResize = useCallback(() => {
    const w = parseInt(resizeWStr, 10);
    const h = parseInt(resizeHStr, 10);
    if (w > 0 && h > 0) {
      editor.resize(w, h);
    }
    setActiveTool(null);
  }, [resizeWStr, resizeHStr, editor]);

  // ── Rotate handlers ────────────────────────────────────────────

  const handleRotatePreview = useCallback((angle: number) => {
    if (angle === 0) {
      editor.clearPreview();
    } else {
      editor.previewTransform((src) => {
        const rad = (angle * Math.PI) / 180;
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
      });
    }
  }, [editor]);

  const handleRotateApply = useCallback((angle: number) => {
    editor.commitPreview(`Rotate ${angle.toFixed(1)}\u00B0`);
    setActiveTool(null);
  }, [editor, setActiveTool]);

  // ── Skew / Perspective handlers ─────────────────────────────────

  const handleSkewPreview = useCallback((shearX: number, shearY: number) => {
    if (shearX === 0 && shearY === 0) {
      editor.clearPreview();
    } else {
      editor.previewTransform((src) => {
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
      });
    }
  }, [editor]);

  const handleSkewApply = useCallback((shearX: number, shearY: number) => {
    editor.commitPreview(`Skew (${(shearX * 100).toFixed(0)}%, ${(shearY * 100).toFixed(0)}%)`);
    setActiveTool(null);
  }, [editor, setActiveTool]);

  // ── Export handlers ────────────────────────────────────────────

  const handleExportFile = useCallback(async (format: string, quality: number, w: number, h: number) => {
    const ext = format === "jpeg" ? "jpg" : format;
    const defaultName = pathBasename(filePath ?? "", "image").replace(/\.[^.]+$/, "");
    const blob = (w === editor.dims.w && h === editor.dims.h)
      ? await editor.exportToBlob(format as "png" | "jpeg" | "webp" | "avif", quality)
      : await editor.exportResized(format as "png" | "jpeg" | "webp" | "avif", quality, w, h);
    if (!blob) return;

    const buffer = await blob.arrayBuffer();
    const data = Array.from(new Uint8Array(buffer));
    if (toolMode) {
      setSaveNotice("Saving files from the New Tab tool tab is not available in this local build. Add Image Editor to a project as an Applet to save to disk.");
      return;
    }
    await adapter.saveImageWithDialog({
      defaultFileName: `${defaultName}_export.${ext}`,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      data,
    });
  }, [filePath, editor, adapter, toolMode, setSaveNotice]);

  const getEstimatedSize = useCallback(async (format: string, quality: number, w: number, h: number): Promise<number | null> => {
    const blob = (w === editor.dims.w && h === editor.dims.h)
      ? await editor.exportToBlob(format as "png" | "jpeg" | "webp" | "avif", quality)
      : await editor.exportResized(format as "png" | "jpeg" | "webp" | "avif", quality, w, h);
    return blob?.size ?? null;
  }, [editor]);

  // ── Levels handlers ────────────────────────────────────────────

  const handleLevelsPreview = useCallback((config: { blackPoint: number; whitePoint: number; gamma: number; channel: "all" | "r" | "g" | "b" } | null) => {
    editor.setRenderOpts({
      cropRect: activeTool === "crop" ? cropRect : null,
      zoom, panX, panY,
      previewRotation: 0,
      levelsConfig: config,
    });
  }, [editor, activeTool, cropRect, zoom, panX, panY]);

  const handleLevelsApply = useCallback((bp: number, wp: number, g: number, ch: "all" | "r" | "g" | "b") => {
    editor.applyLevelsCommit(bp, wp, g, ch);
    setActiveTool(null);
  }, [editor]);

  // ── Curves handlers ────────────────────────────────────────────

  const handleCurvesPreview = useCallback((config: { lut: Uint8Array; channel: "all" | "r" | "g" | "b" } | null) => {
    editor.setRenderOpts({
      cropRect: activeTool === "crop" ? cropRect : null,
      zoom, panX, panY,
      previewRotation: 0,
      levelsConfig: null,
      curvesLUT: config,
    });
  }, [editor, activeTool, cropRect, zoom, panX, panY]);

  const handleCurvesApply = useCallback((lut: Uint8Array, channel: "all" | "r" | "g" | "b") => {
    editor.applyCurvesCommit(lut, channel);
    setActiveTool(null);
  }, [editor]);

  // ── Onboarding ────────────────────────────────────────────────

  const notice = saveNotice && (
    <div
      role="alert"
      className="page-image-editor__save-notice absolute left-1/2 bottom-6 z-50 -translate-x-1/2 flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm shadow-lg"
    >
      <span>{saveNotice}</span>
      <button
        type="button"
        className="opacity-70 hover:opacity-100"
        aria-label="Dismiss"
        onClick={() => setSaveNotice(null)}
      >
        <X size={14} />
      </button>
    </div>
  );

  // Suppress empty-card while filePath is still hydrating from the
  // applet-state bridge. Otherwise a remount with a stored file path
  // briefly flashes "no file selected" before the bridge.get() resolves.
  if (!filePath) {
    if (!filePathHydrated) {
      return <LoadingSpinner label="Loading image…" />;
    }
    return (
      <div className="page-image-editor page-image-editor--empty absolute inset-0 bg-background flex items-center justify-center">
        <div className="page-image-editor__empty-card flex flex-col items-center gap-4 max-w-xs text-center">
          <Paintbrush size={48} className="page-image-editor__empty-icon opacity-70" />
          <div className="page-image-editor__empty-text">
            <h2 className="page-image-editor__empty-title text-lg font-medium tracking-tight">Image Editor</h2>
            <p className="page-image-editor__empty-desc mt-1 opacity-70">
              Drag and drop an image to edit, or choose an option below
            </p>
          </div>
          <div className="page-image-editor__empty-actions flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleOpenDialog}>
              Open Image
            </Button>
            <Button variant="outline" size="sm" disabled title="Coming soon">
              New Canvas
            </Button>
          </div>
        </div>
        {notice}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="page-image-editor page-image-editor--error absolute inset-0 bg-background flex items-center justify-center">
        <div className="page-image-editor__error-card flex flex-col items-center gap-3 max-w-lg px-6 text-center">
          <h2 className="page-image-editor__error-title text-lg font-medium tracking-tight">
            {loadError.title}
          </h2>
          <p className="page-image-editor__error-msg opacity-70">{loadError.message}</p>
          <p className="page-image-editor__error-hint opacity-70">{loadError.hint}</p>
          <div className="page-image-editor__error-details w-full rounded-md border border-border/60 bg-foreground/[0.04] p-3 text-left">
            <p className="page-image-editor__error-details-label font-medium">Technical details</p>
            <p className="page-image-editor__error-details-message mt-1 opacity-70 break-words select-text">
              {loadError.technicalDetails}
            </p>
          </div>
          <div className="page-image-editor__error-actions flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setLoadError(null);
                setReloadTick((tick) => tick + 1);
              }}
            >
              Retry
            </Button>
            {!embedded && (
              <Button variant="outline" size="sm" onClick={handleOpenDialog}>
                {loadError.stage === "outside" ? "Choose the Image" : "Try Another File"}
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!editor.loaded) {
    return <LoadingSpinner label="Loading image…" />;
  }

  // ── Editor ────────────────────────────────────────────────────

  const cropValid = cropRect && cropRect.w > 0 && cropRect.h > 0 &&
    cropRect.x + cropRect.w > 0 && cropRect.y + cropRect.h > 0 &&
    cropRect.x < editor.dims.w && cropRect.y < editor.dims.h;
  const resizeW = parseInt(resizeWStr, 10);
  const resizeH = parseInt(resizeHStr, 10);
  const resizeValid = resizeW > 0 && resizeH > 0;

  const canvasCursor = (() => {
    if (isPanning) return "grabbing";
    if (spaceHeld) return "grab";
    if (activeTool === "eyedropper") return "crosshair";
    if (activeTool === "crop") return "crosshair";
    if (activeTool === "draw") {
      // Brush/eraser: hide native cursor when BrushCursor is visible
      if ((drawSubTool === "brush" || drawSubTool === "eraser") && cursorOverCanvas) return "none";
      return "crosshair";
    }
    if (activeTool === "annotate") return "crosshair";
    if (activeTool === "text") return "text";
    if (activeTool === "select") return "crosshair";
    return "default";
  })();

  const showBrushCursor = activeTool === "draw" && (drawSubTool === "brush" || drawSubTool === "eraser") && cursorOverCanvas;

  return (
    <div className="page-image-editor absolute inset-0 bg-background flex flex-col">
      {notice}
      {/* ── Top Bar ─────────────────────────────────────────────── */}
      <div className="page-image-editor__topbar border-b-[0.5px] border-header-border flex items-center px-2 gap-0.5 shrink-0" style={{ height: "var(--toolbar-height)" }}>
        <ToolBtn icon={Undo2} label="Undo (⌘Z)" onClick={editor.undo} disabled={!editor.canUndo} />
        <ToolBtn icon={Redo2} label="Redo (⌘⇧Z)" onClick={editor.redo} disabled={!editor.canRedo} />

        <Divider />

        <div className="page-image-editor__history-btn relative">
          <ToolBtn icon={Clock} label="History (H)" onClick={() => toggleTool("history")} active={activeTool === "history"} />
          {editor.historyLength > 1 && (
            <span className="page-image-editor__history-badge absolute -top-0.5 -right-0.5 min-w-3 h-3 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[8px] leading-none px-0.5">
              {editor.historyLength}
            </span>
          )}
        </div>

        {/* Contextual actions */}
        {activeTool === "crop" && (
          <>
            <Divider />
            <ToolBtn icon={Check} label="Apply Crop" onClick={handleApplyCrop} disabled={!cropValid} />
            <ToolBtn icon={X} label="Cancel Crop" onClick={handleCancelCrop} />
          </>
        )}
        {activeTool === "adjustments" && editor.hasAdjustments && (
          <>
            <Divider />
            <ToolBtn icon={Check} label="Apply Adjustments" onClick={editor.applyAdjustments} />
            <ToolBtn icon={X} label="Reset Adjustments" onClick={editor.resetAdjustments} />
          </>
        )}

        {/* ── Zoom controls (center) ─── */}
        <div className="page-image-editor__zoom ml-auto flex items-center gap-1">
          <ToolBtn icon={Locate} label="Center (⌘0)" onClick={computeFitView} />
          <button
            className="page-image-editor__zoom-btn page-image-editor__zoom-btn--out w-5 h-5 flex items-center justify-center rounded hover:bg-muted opacity-60 hover:opacity-100"
            title="Zoom Out"
            onClick={() => {
              const newZ = Math.max(0.05, zoom / 1.25);
              const el = containerRef.current;
              if (el) {
                const cx = el.clientWidth / 2;
                const cy = el.clientHeight / 2;
                const scale = newZ / zoom;
                const rawPx = cx - (cx - panX) * scale;
                const rawPy = cy - (cy - panY) * scale;
                const c = clampPan(rawPx, rawPy, newZ);
                zoomRef.current = newZ;
                panXRef.current = c.px;
                panYRef.current = c.py;
                setZoom(newZ);
                setPanX(c.px);
                setPanY(c.py);
              } else {
                setZoom(newZ);
              }
            }}
          >
            <Minus size={12} />
          </button>
          <input
            type="range"
            min={-3}
            max={5}
            step={0.01}
            value={Math.log2(zoom)}
            onChange={(e) => {
              const newZ = Math.pow(2, Number(e.target.value));
              const el = containerRef.current;
              if (el) {
                const cx = el.clientWidth / 2;
                const cy = el.clientHeight / 2;
                const scale = newZ / zoom;
                const rawPx = cx - (cx - panX) * scale;
                const rawPy = cy - (cy - panY) * scale;
                const c = clampPan(rawPx, rawPy, newZ);
                zoomRef.current = newZ;
                panXRef.current = c.px;
                panYRef.current = c.py;
                setZoom(newZ);
                setPanX(c.px);
                setPanY(c.py);
              } else {
                setZoom(newZ);
              }
            }}
            className="page-image-editor__zoom-slider w-20 h-1 accent-primary cursor-pointer"
            title={`${Math.round(zoom * 100)}%`}
          />
          <button
            className="page-image-editor__zoom-btn page-image-editor__zoom-btn--in w-5 h-5 flex items-center justify-center rounded hover:bg-muted opacity-60 hover:opacity-100"
            title="Zoom In"
            onClick={() => {
              const newZ = Math.min(32, zoom * 1.25);
              const el = containerRef.current;
              if (el) {
                const cx = el.clientWidth / 2;
                const cy = el.clientHeight / 2;
                const scale = newZ / zoom;
                const rawPx = cx - (cx - panX) * scale;
                const rawPy = cy - (cy - panY) * scale;
                const c = clampPan(rawPx, rawPy, newZ);
                zoomRef.current = newZ;
                panXRef.current = c.px;
                panYRef.current = c.py;
                setZoom(newZ);
                setPanX(c.px);
                setPanY(c.py);
              } else {
                setZoom(newZ);
              }
            }}
          >
            <Plus size={12} />
          </button>
          <span className="page-image-editor__zoom-value text-[10px] tabular-nums opacity-60 w-8 text-center">{Math.round(zoom * 100)}%</span>
        </div>

        <div className="page-image-editor__file-actions flex items-center gap-0.5">
          {!embedded && <ToolBtn icon={FolderOpen} label="Open Image" onClick={handleOpenDialog} />}
          <ToolBtn icon={saving ? (p) => <Loader2 {...p} className={`${p.className ?? ""} animate-spin`} /> : Save} label={saving ? "Saving…" : "Save (⌘S)"} onClick={handleSave} disabled={saving || !editor.isDirty} />
          <ToolBtn icon={Download} label="Save As (⌘⇧S)" onClick={handleSaveAs} />
          <ToolBtn icon={FileOutput} label="Export (⌘⇧E)" onClick={() => toggleTool("export")} active={activeTool === "export"} />
          {!embedded && (
            <>
              <Divider />
              <button
                onClick={handleCloseImage}
                title="Close Image"
                className="page-image-editor__close-btn flex items-center gap-1 px-1.5 h-6 rounded-md hover:bg-foreground/[0.06] opacity-70 hover:opacity-100 leading-none"
              >
                <X size={13} />
                <span className="page-image-editor__close-btn-label">Close</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* ── Main area ──────────────────────────────────────────── */}
      <div className="page-image-editor__main flex flex-1 min-h-0">
        {/* ── Tool Sidebar ─────────────────────────────────────── */}
        <div className="page-image-editor__sidebar w-8 border-r-[0.5px] border-header-border flex flex-col items-center py-1 gap-0.5 shrink-0">
          <ToolBtn icon={RotateCw} label="Rotate Clockwise" onClick={editor.rotateCW} tooltip="right" />
          <ToolBtn icon={RotateCcw} label="Rotate Counter-Clockwise" onClick={editor.rotateCCW} tooltip="right" />
          <ToolBtn icon={FlipHorizontal} label="Flip Horizontal" onClick={editor.flipH} tooltip="right" />
          <ToolBtn icon={FlipVertical} label="Flip Vertical" onClick={editor.flipV} tooltip="right" />
          <ToolBtn icon={RotateCw} label="Free Rotate" onClick={() => toggleTool("rotate")} active={activeTool === "rotate"} tooltip="right" />
          <ToolBtn icon={Maximize} label="Skew (W)" onClick={() => toggleTool("skew")} active={activeTool === "skew"} tooltip="right" />

          <HDivider />

          <ToolBtn icon={SlidersHorizontal} label="Adjustments (A)" onClick={() => toggleTool("adjustments")} active={activeTool === "adjustments"} tooltip="right" />
          <ToolBtn icon={BarChart3} label="Levels (L)" onClick={() => toggleTool("levels")} active={activeTool === "levels"} tooltip="right" />
          <ToolBtn icon={Spline} label="Curves (U)" onClick={() => toggleTool("curves")} active={activeTool === "curves"} tooltip="right" />

          <HDivider />

          <ToolBtn icon={Crop} label="Crop (C)" onClick={() => toggleTool("crop")} active={activeTool === "crop"} tooltip="right" />
          <ToolBtn icon={Scaling} label="Resize (R)" onClick={() => toggleTool("resize")} active={activeTool === "resize"} tooltip="right" />

          <HDivider />

          <ToolBtn icon={Pencil} label="Draw (B)" onClick={() => toggleTool("draw")} active={activeTool === "draw"} tooltip="right" />
          <ToolBtn icon={MessageSquare} label="Annotate (N)" onClick={() => toggleTool("annotate")} active={activeTool === "annotate"} tooltip="right" />
          <ToolBtn icon={Type} label="Text (T)" onClick={() => toggleTool("text")} active={activeTool === "text"} tooltip="right" />
          <ToolBtn icon={BoxSelect} label="Select (S)" onClick={() => toggleTool("select")} active={activeTool === "select"} tooltip="right" />

          <HDivider />

          {/* AI tool hidden until ready */}
          {/* <ToolBtn icon={Sparkles} label="AI (J)" onClick={() => toggleTool("ai")} active={activeTool === "ai"} tooltip="right" /> */}
          <ToolBtn icon={Pipette} label="Eyedropper (I)" onClick={() => toggleTool("eyedropper")} active={activeTool === "eyedropper"} tooltip="right" />
        </div>

        {/* Canvas container */}
        <div
          ref={containerRef}
          className="page-image-editor__canvas-wrap flex-1 relative overflow-hidden"
          style={{ cursor: selectionProcessing ? "wait" : canvasCursor }}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={handleCanvasMouseUp}
          onMouseLeave={(e) => { handleCanvasMouseUp(e); cursorScreenRef.current = null; setCursorOverCanvas(false); }}
          onMouseEnter={() => setCursorOverCanvas(true)}
        >
          {showRulers && editor.loaded && (
            <RulersOverlay
              zoom={zoom}
              panX={panX}
              panY={panY}
              imageDims={editor.dims}
              onAddGuide={handleAddGuide}
            />
          )}
          <canvas
            ref={editor.displayRef}
            className="page-image-editor__canvas absolute inset-0"
          />
          {activeTool === "draw" && (drawSubTool === "rectangle" || drawSubTool === "ellipse" || drawSubTool === "line" || drawSubTool === "polygon" || drawSubTool === "star" || drawSubTool === "gradient") && (
            <ShapeOverlay containerRef={containerRef} canvasRef={overlayCanvasRef} />
          )}
          {activeTool === "draw" && drawSubTool === "pen" && penAnchors.length > 0 && (
            <PenOverlay
              anchors={penAnchors}
              mousePosRef={penMousePosRef}
              zoom={zoom}
              panX={panX}
              panY={panY}
              closed={penClosed}
            />
          )}
          {activeTool === "annotate" && (annotateSubTool === "arrow" || annotateSubTool === "curved-arrow" || annotateSubTool === "rect-highlight" || annotateSubTool === "ellipse-highlight" || annotateSubTool === "callout" || annotateSubTool === "blur-region" || annotateSubTool === "pixelate-region") && (
            <ShapeOverlay containerRef={containerRef} canvasRef={overlayCanvasRef} />
          )}
          {activeTool === "select" && (selectSubTool === "rectangular" || selectSubTool === "elliptical") && (
            <ShapeOverlay containerRef={containerRef} canvasRef={overlayCanvasRef} />
          )}
          {selectionState?.mask && (
            <SelectionOverlay
              mask={selectionState.mask}
              maskWidth={selectionState.width}
              maskHeight={selectionState.height}
              zoom={zoom}
              panX={panX}
              panY={panY}
              containerRef={containerRef}
            />
          )}
          {selectionProcessing && (
            <div className="page-image-editor__select-processing absolute inset-0 flex items-center justify-center pointer-events-none" style={{ zIndex: 20 }}>
              <div className="page-image-editor__select-processing-indicator flex items-center gap-2 rounded-lg bg-background/80 px-3 py-2 shadow-sm border border-border/40">
                <svg className="page-image-editor__select-processing-spinner animate-spin" width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.5" opacity="0.25" />
                  <path d="M7 1a6 6 0 0 1 6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <span className="page-image-editor__select-processing-label opacity-70">Processing selection…</span>
              </div>
            </div>
          )}
          {editingTextLayerId && editingTextData && (
              <TextOverlay
                textData={editingTextData}
                layerX={editingTextData.x ?? 0}
                layerY={editingTextData.y ?? 0}
                zoom={zoom}
                panX={panX}
                panY={panY}
                onChange={(text) => {
                  setTextInput(text);
                  setEditingTextData(prev => prev ? { ...prev, text } : null);
                }}
                onMaxWidthChange={(w) => {
                  setEditingTextData(prev => prev ? { ...prev, maxWidth: w } : null);
                }}
                onPositionChange={(x, y) => {
                  setEditingTextData(prev => prev ? { ...prev, x, y } : null);
                }}
                onCommit={() => {
                  if (editingTextData) {
                    editor.updateTextLayer(editingTextLayerId, editingTextData, true);
                    editor.commitTextEdit();
                  }
                  isNewTextLayerRef.current = false;
                  editingTextBackupRef.current = null;
                  setEditingTextLayerId(null);
                  setEditingTextData(null);
                }}
                onCancel={() => {
                  if (isNewTextLayerRef.current) {
                    // New text layer — undo to remove it entirely
                    editor.undo();
                  } else if (editingTextBackupRef.current && editingTextLayerId) {
                    // Existing text layer — restore original
                    editor.updateTextLayer(editingTextLayerId, editingTextBackupRef.current, true);
                  }
                  isNewTextLayerRef.current = false;
                  editingTextBackupRef.current = null;
                  setEditingTextLayerId(null);
                  setEditingTextData(null);
                }}
              />
          )}
          {showBrushCursor && (
            <BrushCursor
              posRef={cursorScreenRef}
              size={brushSize * zoom}
              visible
            />
          )}
        </div>

        {/* Right-side tool panel (inside this page: Webview frame tier) */}
        <aside className="page-image-editor__widget-panel w-72 shrink-0 border-l-[0.5px] border-header-border min-h-0 flex flex-col bg-background">
          <Provider store={getDefaultStore()}>
            <ImageEditorPanel />
          </Provider>
        </aside>

      </div>

      {/* ── Footer (tunneled to global pane footer) ─────────── */}
      <PaneFooterPortal
        label={filePath ? pathBasename(filePath) : null}
        right={
          <>
            <span className="page-image-editor__footer-dims tabular-nums">{editor.dims.w} × {editor.dims.h}</span>
            <span className="page-image-editor__footer-zoom tabular-nums">{Math.round(zoom * 100)}%</span>
            <button
              onClick={computeFitView}
              title="Fit to View (⌘0)"
              className="page-image-editor__footer-btn page-image-editor__footer-btn--fit flex items-center gap-1 hover:opacity-100"
            >
              <Maximize size={10} />
              Fit
            </button>
            {activeTool === "crop" && cropValid && (
              <span className="page-image-editor__footer-crop tabular-nums">
                Crop: {Math.round(cropRect.w)} × {Math.round(cropRect.h)}
              </span>
            )}
            <button
              onClick={() => {
                setAutoSaveEnabled(!autoSaveEnabled);
              }}
              className={`page-image-editor__footer-btn page-image-editor__footer-btn--autosave ${autoSaveEnabled ? "" : "page-image-editor__footer-btn--off"} flex items-center gap-1 hover:opacity-100 ${autoSaveEnabled ? "" : "opacity-40"}`}
              title="Toggle auto-save (60s)"
            >
              {autoSaveEnabled ? "Auto-save" : "Auto-save off"}
            </button>
            <button
              onClick={() => setShowRulers(!showRulers)}
              className={`page-image-editor__footer-btn page-image-editor__footer-btn--rulers ${showRulers ? "" : "page-image-editor__footer-btn--off"} flex items-center gap-1 hover:opacity-100 ${showRulers ? "" : "opacity-40"}`}
              title="Toggle rulers & guides"
            >
              Rulers
            </button>
            {saving && (
              <span className="page-image-editor__footer-saving flex items-center gap-1 text-foreground/70">
                <Loader2 size={10} className="animate-spin" />
                Saving…
              </span>
            )}
            {!saving && lastAutoSave > 0 && (
              <span className="page-image-editor__footer-saved text-green-500">Saved</span>
            )}
          </>
        }
      />
      {showShortcuts && <ShortcutOverlay onClose={() => setShowShortcuts(false)} />}

      {/* ── Portal panels (rendered into widget accordion containers) ── */}
      {/* Only the active tab renders portals to avoid duplicating content */}
      {isTabActive && (() => {
        const portals: React.ReactNode[] = [];
        const c = (id: string) => panelContainers.get(id);

        if (c("adjustments")) portals.push(createPortal(
          <div className="page-image-editor__adjustments-portal flex flex-col overflow-y-auto">
            {ADJUSTMENT_SECTIONS.map((section, i) => (
              <AdjustmentSection
                key={section.id}
                label={section.label}
                fields={section.fields}
                adjustments={editor.adjustments}
                onChange={editor.updateAdjustment}
                defaultOpen={i === 0}
              />
            ))}
            <div className="page-image-editor__adjustments-presets border-b border-border/30">
              <PresetSection
                ctx={ctx}
                adjustments={editor.adjustments}
                onPresetClick={handlePresetClick}
              />
            </div>
            <div className="page-image-editor__adjustments-actions px-4 py-3 flex gap-2">
              <Button variant="outline" size="sm" className="flex-1" onClick={editor.resetAdjustments} disabled={!editor.hasAdjustments}>Reset</Button>
              <Button size="sm" className="flex-1" onClick={editor.applyAdjustments} disabled={!editor.hasAdjustments}>Apply</Button>
            </div>
          </div>,
          c("adjustments")!,
        ));

        if (c("crop")) portals.push(createPortal(
          <CropPanel
            cropRect={cropRect}
            cropAspect={cropAspect}
            onAspectChange={handleCropAspectChange}
            onApply={handleApplyCrop}
            onCancel={handleCancelCrop}
            cropValid={!!cropValid}
          />,
          c("crop")!,
        ));

        if (c("resize")) portals.push(createPortal(
          <ResizePanel
            widthStr={resizeWStr}
            heightStr={resizeHStr}
            originalW={originalDimsRef.current.w}
            originalH={originalDimsRef.current.h}
            lockAspect={lockAspect}
            onWidthChange={handleResizeW}
            onHeightChange={handleResizeH}
            onLockToggle={() => setLockAspect(!lockAspect)}
            onPercentChange={handleResizePercent}
            onPreset={handleResizePreset}
            onApply={handleApplyResize}
            resizeValid={resizeValid}
          />,
          c("resize")!,
        ));

        if (c("rotate")) portals.push(createPortal(
          <RotatePanel
            onApply={handleRotateApply}
            onCancel={() => { editor.clearPreview(); setActiveTool(null); }}
            onPreview={handleRotatePreview}
            isActive={activeTool === "rotate"}
          />,
          c("rotate")!,
        ));

        if (c("skew")) portals.push(createPortal(
          <SkewPanel
            onApply={handleSkewApply}
            onCancel={() => { editor.clearPreview(); setActiveTool(null); }}
            onPreview={handleSkewPreview}
          />,
          c("skew")!,
        ));

        if (c("draw")) portals.push(createPortal(
          <DrawPanel
            subTool={drawSubTool}
            onSubToolChange={setDrawSubTool}
            brushColor={brushColor}
            brushSize={brushSize}
            onColorChange={setBrushColor}
            onSizeChange={setBrushSize}
            shapeFill={shapeFill}
            shapeFillColor={shapeFillColor}
            shapeStroke={shapeStroke}
            shapeStrokeColor={shapeStrokeColor}
            shapeStrokeWidth={shapeStrokeWidth}
            shapeOpacity={shapeOpacity}
            rectCornerRadius={rectCornerRadius}
            onShapeFillToggle={() => setShapeFill((v) => !v)}
            onShapeFillColorChange={setShapeFillColor}
            onShapeStrokeToggle={() => setShapeStroke((v) => !v)}
            onShapeStrokeColorChange={setShapeStrokeColor}
            onShapeStrokeWidthChange={setShapeStrokeWidth}
            onShapeOpacityChange={setShapeOpacity}
            onRectCornerRadiusChange={setRectCornerRadius}
            polygonSides={polygonSides}
            onPolygonSidesChange={setPolygonSides}
            starPoints={starPoints}
            starInnerRatio={starInnerRatio}
            onStarPointsChange={setStarPoints}
            onStarInnerRatioChange={setStarInnerRatio}
            fillTolerance={fillTolerance}
            onFillToleranceChange={setFillTolerance}
            lineCap={lineCap}
            onLineCapChange={setLineCap}
            gradientType={gradientType}
            gradientStartColor={gradientStartColor}
            gradientEndColor={gradientEndColor}
            onGradientTypeChange={setGradientType}
            onGradientStartColorChange={setGradientStartColor}
            onGradientEndColorChange={setGradientEndColor}
          />,
          c("draw")!,
        ));

        if (c("eyedropper")) portals.push(createPortal(
          <EyedropperPanel sampledColor={sampledColor} />,
          c("eyedropper")!,
        ));

        if (c("levels")) portals.push(createPortal(
          <LevelsPanel
            getImageData={editor.getWorkingImageData}
            onPreview={handleLevelsPreview}
            onApply={handleLevelsApply}
            onCancel={() => setActiveTool(null)}
            isActive={activeTool === "levels"}
          />,
          c("levels")!,
        ));

        if (c("curves")) portals.push(createPortal(
          <CurvesPanel
            onPreview={handleCurvesPreview}
            onApply={handleCurvesApply}
            onCancel={() => setActiveTool(null)}
            isActive={activeTool === "curves"}
          />,
          c("curves")!,
        ));

        if (c("export")) portals.push(createPortal(
          <ExportPanel
            ctx={ctx}
            currentDims={editor.dims}
            onExport={handleExportFile}
            onCancel={() => setActiveTool(null)}
            getEstimatedSize={getEstimatedSize}
          />,
          c("export")!,
        ));

        if (c("history")) portals.push(createPortal(
          <HistoryPanel
            historyLength={editor.historyLength}
            historyIndex={editor.historyIndex}
            onJump={editor.jumpToHistory}
            getLabel={editor.getHistoryLabel}
            getThumbnail={editor.getHistoryThumbnail}
          />,
          c("history")!,
        ));

        if (c("annotate")) portals.push(createPortal(
          <AnnotatePanel
            subTool={annotateSubTool}
            onSubToolChange={setAnnotateSubTool}
            color={annotateColor}
            onColorChange={setAnnotateColor}
            thickness={annotateThickness}
            onThicknessChange={setAnnotateThickness}
            opacity={annotateOpacity}
            onOpacityChange={setAnnotateOpacity}
            arrowHeadSize={arrowHeadSize}
            onArrowHeadSizeChange={setArrowHeadSize}
            calloutText={calloutText}
            onCalloutTextChange={setCalloutText}
            labelText={labelText}
            onLabelTextChange={setLabelText}
            markerNumber={markerNumber}
            onMarkerNumberChange={setMarkerNumber}
            blurStrength={blurStrength}
            onBlurStrengthChange={setBlurStrength}
            pixelateSize={pixelateSize}
            onPixelateSizeChange={setPixelateSize}
          />,
          c("annotate")!,
        ));

        if (c("text")) portals.push(createPortal(
          <TextPanel
            textInput={textInput}
            onTextInputChange={setTextInput}
            textFont={textFont}
            onTextFontChange={setTextFont}
            textSize={textSize}
            onTextSizeChange={setTextSize}
            textWeight={textWeight}
            onTextWeightChange={setTextWeight}
            textStyle={textStyle}
            onTextStyleChange={setTextStyle}
            textColor={textColor}
            onTextColorChange={setTextColor}
            textStroke={textStroke}
            onTextStrokeToggle={() => setTextStroke((v) => !v)}
            textStrokeColor={textStrokeColor}
            onTextStrokeColorChange={setTextStrokeColor}
            textStrokeWidth={textStrokeWidth}
            onTextStrokeWidthChange={setTextStrokeWidth}
            textShadow={textShadow}
            onTextShadowToggle={() => setTextShadow((v) => !v)}
            textShadowX={textShadowX}
            onTextShadowXChange={setTextShadowX}
            textShadowY={textShadowY}
            onTextShadowYChange={setTextShadowY}
            textShadowBlur={textShadowBlur}
            onTextShadowBlurChange={setTextShadowBlur}
            textShadowColor={textShadowColor}
            onTextShadowColorChange={setTextShadowColor}
            textAlign={textAlign}
            onTextAlignChange={setTextAlign}
            textLetterSpacing={textLetterSpacing}
            onTextLetterSpacingChange={setTextLetterSpacing}
            textLineHeight={textLineHeight}
            onTextLineHeightChange={setTextLineHeight}
            onAddText={() => {
              // Commit current edit first if active
              if (editingTextLayerId && editingTextData) {
                editor.updateTextLayer(editingTextLayerId, editingTextData, true);
                editor.commitTextEdit();
                setEditingTextLayerId(null);
                setEditingTextData(null);
                editingTextBackupRef.current = null;
              }
              const td: TextLayerData = {
                text: textInput,
                fontFamily: textFont,
                fontSize: textSize,
                fontWeight: textWeight,
                fontStyle: textStyle,
                color: textColor,
                strokeColor: textStroke ? textStrokeColor : null,
                strokeWidth: textStrokeWidth,
                shadowOffsetX: textShadow ? textShadowX : 0,
                shadowOffsetY: textShadow ? textShadowY : 0,
                shadowBlur: textShadow ? textShadowBlur : 0,
                shadowColor: textShadowColor,
                alignment: textAlign,
                letterSpacing: textLetterSpacing,
                lineHeight: textLineHeight,
                maxWidth: null,
                x: Math.round(editor.dims.w / 4),
                y: Math.round(editor.dims.h / 4),
              };
              editor.addTextLayer(textInput, td);
              isNewTextLayerRef.current = true;
              const stack = editor.layerStackRef.current;
              if (stack?.activeLayerId) enterTextEditMode(stack.activeLayerId);
            }}
          />,
          c("text")!,
        ));

        if (c("select")) portals.push(createPortal(
          <SelectPanel
            subTool={selectSubTool}
            onSubToolChange={setSelectSubTool}
            selectMode={selectMode}
            onSelectModeChange={setSelectMode}
            featherRadius={featherRadius}
            onFeatherRadiusChange={setFeatherRadius}
            wandTolerance={wandTolerance}
            onWandToleranceChange={setWandTolerance}
            onSelectAll={() => {
              const mask = createRectSelection(editor.dims.w, editor.dims.h, 0, 0, editor.dims.w, editor.dims.h, 0);
              setSelectionState({ path: [], mask, width: editor.dims.w, height: editor.dims.h });
            }}
            onDeselect={() => setSelectionState(null)}
            onInvertSelection={() => {
              if (selectionState?.mask) {
                const inv = invertSelection(selectionState.mask);
                setSelectionState({ ...selectionState, mask: inv });
              }
            }}
            onCopySelection={() => {
              if (selectionState?.mask) editor.copySelection(selectionState.mask, selectionState.width, selectionState.height);
            }}
            onCutSelection={() => {
              if (selectionState?.mask) {
                editor.cutSelection(selectionState.mask, selectionState.width, selectionState.height);
                setSelectionState(null);
              }
            }}
            onDeleteSelection={() => {
              if (selectionState?.mask) {
                editor.deleteSelection(selectionState.mask, selectionState.width, selectionState.height);
                setSelectionState(null);
              }
            }}
            onFillSelection={() => {
              if (selectionState?.mask) {
                editor.fillSelection(selectionState.mask, selectionState.width, selectionState.height, brushColor);
                setSelectionState(null);
              }
            }}
            hasSelection={!!selectionState?.mask}
            processing={selectionProcessing}
          />,
          c("select")!,
        ));

        if (c("ai")) portals.push(createPortal(
          <AiImagePanel
            onInsertLayer={(dataUrl, name) => {
              const img = new Image();
              img.onload = () => {
                const canvas = document.createElement("canvas");
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                canvas.getContext("2d")!.drawImage(img, 0, 0);
                editor.addImageLayer(canvas, name);
              };
              img.src = dataUrl;
            }}
            getCanvasDataUrl={() => {
              const stack = editor.layerStackRef.current;
              if (!stack) return null;
              return stack.composite().toDataURL("image/png");
            }}
            getSelectionMask={() => {
              if (!selectionState?.mask) return null;
              const stack = editor.layerStackRef.current;
              if (!stack) return null;
              // Source image as data URL
              const sourceDataUrl = stack.composite().toDataURL("image/png");
              // Create mask image (white = fill, black = keep)
              const maskCanvas = document.createElement("canvas");
              maskCanvas.width = selectionState.width;
              maskCanvas.height = selectionState.height;
              const mctx = maskCanvas.getContext("2d")!;
              const maskData = mctx.createImageData(selectionState.width, selectionState.height);
              for (let i = 0; i < selectionState.mask.length; i++) {
                const v = selectionState.mask[i];
                maskData.data[i * 4] = v;
                maskData.data[i * 4 + 1] = v;
                maskData.data[i * 4 + 2] = v;
                maskData.data[i * 4 + 3] = 255;
              }
              mctx.putImageData(maskData, 0, 0);
              return { maskDataUrl: maskCanvas.toDataURL("image/png"), sourceDataUrl };
            }}
          />,
          c("ai")!,
        ));

        if (c("layers")) portals.push(createPortal(
          <LayerPanel
            revision={editor.historyIndex + editor.layerRevision}
            onAddLayer={editor.addLayer}
            onAddGroup={editor.addGroup}
            onDeleteLayer={editor.deleteLayer}
            onDuplicateLayer={editor.duplicateLayer}
            onMoveLayer={editor.moveLayer}
            onSelectLayer={editor.setActiveLayer}
            onToggleVisibility={editor.setLayerVisibility}
            onToggleLock={editor.setLayerLocked}
            onRename={editor.setLayerName}
            onOpacityChange={editor.setLayerOpacity}
            onBlendModeChange={handleLayerBlendModeChange}
            onSetParent={editor.setLayerParent}
            onToggleCollapse={editor.setGroupCollapsed}
          />,
          c("layers")!,
        ));

        return portals;
      })()}

      <Modal
        open={closeConfirmTarget !== null}
        onClose={() => setCloseConfirmTarget(null)}
        size="sm"
        className="page-image-editor__close-dialog"
      >
        <Modal.Header>Unsaved changes</Modal.Header>
        <Modal.Body>
          <p className="text-sm text-muted-foreground">
            Save your changes before closing the image editor?
          </p>
        </Modal.Body>
        <Modal.Footer className="justify-end">
          <Button
            variant="ghost"
            onClick={() => setCloseConfirmTarget(null)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              const target = closeConfirmTarget;
              if (!target) return;
              if (target.kind === "image") doCloseImage();
              else void confirmContentOverlayClose(target.id);
            }}
            disabled={saving}
          >
            Discard
          </Button>
          <Button
            onClick={async () => {
              const target = closeConfirmTarget;
              if (!target) return;
              const saved = await handleSave();
              if (!saved) return;
              if (target.kind === "image") doCloseImage();
              else await confirmContentOverlayClose(target.id);
            }}
            disabled={saving}
          >
            {saving ? (
              <>
                <Loader2 className="animate-spin" />
                Saving…
              </>
            ) : (
              "Save & Close"
            )}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
