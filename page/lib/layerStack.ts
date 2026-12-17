// ── Layer Stack — Core Data Model ────────────────────────────────────
//
// Each layer owns an offscreen HTMLCanvasElement.  `composite()` flattens
// all visible layers bottom-to-top, respecting opacity & blend modes,
// and returns a single canvas suitable for the display render pipeline.
//
// Groups composite their children in isolation (onto an intermediate
// canvas) before blending the group result into the main composite.

// ── Blend Modes ─────────────────────────────────────────────────────

export type BlendMode =
  | "source-over"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color-dodge"
  | "color-burn"
  | "hard-light"
  | "soft-light"
  | "difference"
  | "exclusion";

export const BLEND_MODES: { value: BlendMode; label: string }[] = [
  { value: "source-over", label: "Normal" },
  { value: "multiply", label: "Multiply" },
  { value: "screen", label: "Screen" },
  { value: "overlay", label: "Overlay" },
  { value: "darken", label: "Darken" },
  { value: "lighten", label: "Lighten" },
  { value: "color-dodge", label: "Color Dodge" },
  { value: "color-burn", label: "Color Burn" },
  { value: "hard-light", label: "Hard Light" },
  { value: "soft-light", label: "Soft Light" },
  { value: "difference", label: "Difference" },
  { value: "exclusion", label: "Exclusion" },
];

// ── Text Layer Data ──────────────────────────────────────────────────

export interface TextLayerData {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  fontStyle: "normal" | "italic";
  color: string;
  strokeColor: string | null;
  strokeWidth: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
  shadowColor: string;
  alignment: "left" | "center" | "right";
  letterSpacing: number;
  lineHeight: number;
  maxWidth: number | null;
  x: number;
  y: number;
}

// ── Layer Kind ──────────────────────────────────────────────────────

export type LayerKind = "image" | "text" | "shape" | "annotation" | "ai";

// ── Layer Types ─────────────────────────────────────────────────────

export interface LayerData {
  id: string;
  name: string;
  kind: LayerKind;
  canvas: HTMLCanvasElement;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..1
  blendMode: BlendMode;
  parentId: string | null; // null = root level
  textData?: TextLayerData;
}

export interface LayerGroupData {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..1
  blendMode: BlendMode;
  collapsed: boolean;
  parentId: string | null;
}

export type LayerNode =
  | (LayerData & { type: "layer" })
  | (LayerGroupData & { type: "group" });

// ── Snapshot (for undo/redo history) ────────────────────────────────

export interface LayerSnapshot {
  id: string;
  name: string;
  kind?: LayerKind; // only for layers
  type: "layer" | "group";
  imageData: ImageData | null; // null for groups
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  parentId: string | null;
  collapsed?: boolean; // only for groups
  textData?: TextLayerData;
}

// ── Helpers ─────────────────────────────────────────────────────────

function generateId(): string {
  return crypto.randomUUID();
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function cloneCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const c = createCanvas(source.width, source.height);
  c.getContext("2d")!.drawImage(source, 0, 0);
  return c;
}

// ── LayerStack Class ────────────────────────────────────────────────

export class LayerStack {
  nodes: LayerNode[] = []; // idx 0 = bottom
  activeLayerId: string | null = null;

  private _width: number;
  private _height: number;
  private _dirty = true;
  private _compositeCache: HTMLCanvasElement | null = null;

  constructor(width: number, height: number) {
    this._width = width;
    this._height = height;
  }

  // ── Width / Height ──────────────────────────────────────────────

  get width(): number {
    return this._width;
  }

  get height(): number {
    return this._height;
  }

  /** Update the stack dimensions without modifying layer canvases. */
  setDimensions(w: number, h: number): void {
    this._width = w;
    this._height = h;
  }

  // ── Static factory ────────────────────────────────────────────────

  /** Create a LayerStack from an existing canvas (e.g. workingRef).
   *  The source canvas pixels are copied into a single "Background" layer. */
  static fromCanvas(source: HTMLCanvasElement): LayerStack {
    const stack = new LayerStack(source.width, source.height);
    const canvas = cloneCanvas(source);
    const layer: LayerNode = {
      type: "layer",
      id: generateId(),
      name: "Background",
      kind: "image",
      canvas,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: "source-over",
      parentId: null,
    };
    stack.nodes.push(layer);
    stack.activeLayerId = layer.id;
    stack._dirty = true;
    return stack;
  }

  // ── Layer CRUD ────────────────────────────────────────────────────

  /** Add an empty transparent layer above the active layer.
   *  Inherits parentId from the active layer so new layers
   *  are created inside the same group. */
  addLayer(name?: string, kind: LayerKind = "image"): LayerNode {
    const canvas = createCanvas(this._width, this._height);
    const id = generateId();
    const activeNode = this.activeLayerId ? this._findNode(this.activeLayerId) : undefined;
    const layer: LayerNode = {
      type: "layer",
      id,
      name: name ?? `Layer ${this.nodes.filter((n) => n.type === "layer").length + 1}`,
      kind,
      canvas,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: "source-over",
      parentId: activeNode?.parentId ?? null,
    };

    const activeIdx = this._activeIndex();
    if (activeIdx >= 0) {
      this.nodes.splice(activeIdx + 1, 0, layer);
    } else {
      this.nodes.push(layer);
    }

    this.activeLayerId = id;
    this._dirty = true;
    return layer;
  }

  /** Add a layer populated with image content from a source canvas or image.
   *  Inherits parentId from the active layer. */
  addImageLayer(
    source: HTMLCanvasElement | HTMLImageElement,
    name?: string,
    kind: LayerKind = "image",
  ): LayerNode {
    const canvas = createCanvas(this._width, this._height);
    const ctx = canvas.getContext("2d")!;
    // Draw source at origin (no scaling)
    ctx.drawImage(source, 0, 0);
    const id = generateId();
    const activeNode = this.activeLayerId ? this._findNode(this.activeLayerId) : undefined;
    const layer: LayerNode = {
      type: "layer",
      id,
      name: name ?? `Layer ${this.nodes.filter((n) => n.type === "layer").length + 1}`,
      kind,
      canvas,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: "source-over",
      parentId: activeNode?.parentId ?? null,
    };

    const activeIdx = this._activeIndex();
    if (activeIdx >= 0) {
      this.nodes.splice(activeIdx + 1, 0, layer);
    } else {
      this.nodes.push(layer);
    }

    this.activeLayerId = id;
    this._dirty = true;
    return layer;
  }

  /** Delete a layer by ID. Prevents deleting the last layer. */
  deleteLayer(id: string): boolean {
    const layers = this.nodes.filter((n) => n.type === "layer");
    if (layers.length <= 1 && layers[0]?.id === id) return false;

    const idx = this.nodes.findIndex((n) => n.id === id);
    if (idx < 0) return false;

    // If deleting a group, also remove children
    const node = this.nodes[idx];
    if (node.type === "group") {
      this._removeGroupChildren(id);
    }

    this.nodes.splice(idx, 1);

    // Update active layer if the deleted one was active
    if (this.activeLayerId === id) {
      // Select nearest layer
      const newIdx = Math.min(idx, this.nodes.length - 1);
      this.activeLayerId = newIdx >= 0 ? this.nodes[newIdx].id : null;
    }

    this._dirty = true;
    return true;
  }

  /** Duplicate a layer (copies canvas pixels + properties). */
  duplicateLayer(id: string): LayerNode | null {
    const idx = this.nodes.findIndex((n) => n.id === id);
    if (idx < 0) return null;
    const source = this.nodes[idx];

    if (source.type === "layer") {
      const newId = generateId();
      const dup: LayerNode = {
        type: "layer",
        id: newId,
        name: `${source.name} copy`,
        kind: source.kind,
        canvas: cloneCanvas(source.canvas),
        visible: source.visible,
        locked: false,
        opacity: source.opacity,
        blendMode: source.blendMode,
        parentId: source.parentId,
      };
      this.nodes.splice(idx + 1, 0, dup);
      this.activeLayerId = newId;
      this._dirty = true;
      return dup;
    }

    // Groups: duplicate group header (children are NOT duplicated)
    const newId = generateId();
    const dup: LayerNode = {
      type: "group",
      id: newId,
      name: `${source.name} copy`,
      visible: source.visible,
      locked: false,
      opacity: source.opacity,
      blendMode: source.blendMode,
      collapsed: source.collapsed,
      parentId: source.parentId,
    };
    this.nodes.splice(idx + 1, 0, dup);
    this.activeLayerId = newId;
    this._dirty = true;
    return dup;
  }

  /** Move a layer from one index to another. */
  moveLayer(fromIdx: number, toIdx: number): void {
    if (
      fromIdx < 0 ||
      fromIdx >= this.nodes.length ||
      toIdx < 0 ||
      toIdx >= this.nodes.length ||
      fromIdx === toIdx
    ) {
      return;
    }
    const [node] = this.nodes.splice(fromIdx, 1);
    this.nodes.splice(toIdx, 0, node);
    this._dirty = true;
  }

  // ── Property Setters ──────────────────────────────────────────────

  setVisibility(id: string, visible: boolean): void {
    const node = this._findNode(id);
    if (node) {
      node.visible = visible;
      this._dirty = true;
    }
  }

  setLocked(id: string, locked: boolean): void {
    const node = this._findNode(id);
    if (node) {
      node.locked = locked;
    }
  }

  setOpacity(id: string, opacity: number): void {
    const node = this._findNode(id);
    if (node) {
      node.opacity = Math.max(0, Math.min(1, opacity));
      this._dirty = true;
    }
  }

  setBlendMode(id: string, blendMode: BlendMode): void {
    const node = this._findNode(id);
    if (node) {
      node.blendMode = blendMode;
      this._dirty = true;
    }
  }

  setName(id: string, name: string): void {
    const node = this._findNode(id);
    if (node) {
      node.name = name;
    }
  }

  setGroupCollapsed(id: string, collapsed: boolean): void {
    const node = this._findNode(id);
    if (node && node.type === "group") {
      node.collapsed = collapsed;
    }
  }

  // ── Groups ────────────────────────────────────────────────────────

  /** Add an empty group node.
   *  Inherits parentId from the active layer. */
  addGroup(name?: string): LayerNode {
    const id = generateId();
    const activeNode = this.activeLayerId ? this._findNode(this.activeLayerId) : undefined;
    const group: LayerNode = {
      type: "group",
      id,
      name: name ?? `Group ${this.nodes.filter((n) => n.type === "group").length + 1}`,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: "source-over",
      collapsed: false,
      parentId: activeNode?.parentId ?? null,
    };

    const activeIdx = this._activeIndex();
    if (activeIdx >= 0) {
      this.nodes.splice(activeIdx + 1, 0, group);
    } else {
      this.nodes.push(group);
    }

    this.activeLayerId = id;
    this._dirty = true;
    return group;
  }

  /** Assign a layer to a group (or remove from group with groupId=null).
   *  Also repositions the node in the array so it's adjacent to the group. */
  setParent(layerId: string, groupId: string | null): void {
    const node = this._findNode(layerId);
    if (!node) return;

    // Prevent assigning a group to itself or creating cycles
    if (groupId !== null) {
      if (layerId === groupId) return;
      const group = this._findNode(groupId);
      if (!group || group.type !== "group") return;
    }

    // Remove the node from its current position
    const fromIdx = this.nodes.findIndex((n) => n.id === layerId);
    if (fromIdx < 0) return;
    this.nodes.splice(fromIdx, 1);

    node.parentId = groupId;

    if (groupId !== null) {
      // Place right after the last child of the group (or after the group header)
      const groupIdx = this.nodes.findIndex((n) => n.id === groupId);
      let insertIdx = groupIdx + 1;
      // Skip past existing children of the group
      while (insertIdx < this.nodes.length && this.nodes[insertIdx].parentId === groupId) {
        insertIdx++;
      }
      this.nodes.splice(insertIdx, 0, node);
    } else {
      // Removing from group — place at the end (top of stack)
      this.nodes.push(node);
    }

    this._dirty = true;
  }

  // ── Compositing ───────────────────────────────────────────────────

  /** Flatten all visible layers bottom-to-top and return the composite.
   *  Groups composite their children in isolation first.
   *  Result is cached; returns cached canvas if not dirty. */
  composite(layerFilter?: { layerId: string; fn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void }): HTMLCanvasElement {
    if (!layerFilter && !this._dirty && this._compositeCache) {
      return this._compositeCache;
    }

    const out = createCanvas(this._width, this._height);
    const ctx = out.getContext("2d")!;

    // Gather root-level nodes (parentId === null)
    const rootNodes = this.nodes.filter((n) => n.parentId === null);

    for (const node of rootNodes) {
      if (!node.visible) continue;

      if (node.type === "layer") {
        ctx.save();
        ctx.globalAlpha = node.opacity;
        ctx.globalCompositeOperation = node.blendMode;
        if (layerFilter && node.id === layerFilter.layerId) {
          // Draw a filtered copy of the active layer
          const tmp = createCanvas(node.canvas.width, node.canvas.height);
          const tmpCtx = tmp.getContext("2d")!;
          tmpCtx.drawImage(node.canvas, 0, 0);
          layerFilter.fn(tmpCtx, tmp.width, tmp.height);
          ctx.drawImage(tmp, 0, 0);
        } else {
          ctx.drawImage(node.canvas, 0, 0);
        }
        ctx.restore();
      } else {
        // Group: composite children in isolation
        const groupCanvas = this._compositeGroup(node.id, layerFilter);
        if (groupCanvas) {
          ctx.save();
          ctx.globalAlpha = node.opacity;
          ctx.globalCompositeOperation = node.blendMode;
          ctx.drawImage(groupCanvas, 0, 0);
          ctx.restore();
        }
      }
    }

    if (!layerFilter) {
      this._compositeCache = out;
      this._dirty = false;
    }
    return out;
  }

  // ── Snapshot / Restore (for history) ──────────────────────────────

  /** Capture a snapshot of all layers for undo history.
   *  ImageData is extracted from each layer canvas. */
  takeSnapshot(): LayerSnapshot[] {
    return this.nodes.map((node) => {
      if (node.type === "layer") {
        const ctx = node.canvas.getContext("2d")!;
        const imageData = ctx.getImageData(0, 0, node.canvas.width, node.canvas.height);
        return {
          id: node.id,
          name: node.name,
          kind: node.kind,
          type: "layer" as const,
          imageData,
          visible: node.visible,
          locked: node.locked,
          opacity: node.opacity,
          blendMode: node.blendMode,
          parentId: node.parentId,
          textData: node.textData ? { ...node.textData } : undefined,
        };
      }
      return {
        id: node.id,
        name: node.name,
        type: "group" as const,
        imageData: null,
        visible: node.visible,
        locked: node.locked,
        opacity: node.opacity,
        blendMode: node.blendMode,
        parentId: node.parentId,
        collapsed: node.collapsed,
      };
    });
  }

  /** Restore layers from a snapshot array (from undo history). */
  restoreSnapshot(snapshots: LayerSnapshot[], activeId: string | null): void {
    this.nodes = snapshots.map((snap) => {
      if (snap.type === "layer") {
        const canvas = createCanvas(
          snap.imageData?.width ?? this._width,
          snap.imageData?.height ?? this._height,
        );
        if (snap.imageData) {
          canvas.getContext("2d")!.putImageData(snap.imageData, 0, 0);
        }
        return {
          type: "layer" as const,
          id: snap.id,
          name: snap.name,
          kind: snap.kind ?? "image",
          canvas,
          visible: snap.visible,
          locked: snap.locked,
          opacity: snap.opacity,
          blendMode: snap.blendMode,
          parentId: snap.parentId,
          textData: snap.textData ? { ...snap.textData } : undefined,
        };
      }
      return {
        type: "group" as const,
        id: snap.id,
        name: snap.name,
        visible: snap.visible,
        locked: snap.locked,
        opacity: snap.opacity,
        blendMode: snap.blendMode,
        parentId: snap.parentId,
        collapsed: snap.collapsed ?? false,
      };
    });
    this.activeLayerId = activeId;
    this._dirty = true;
  }

  // ── Bulk Transforms ───────────────────────────────────────────────

  /** Resize all layer canvases to new dimensions. */
  resizeAll(newW: number, newH: number): void {
    if (newW <= 0 || newH <= 0) return;

    for (const node of this.nodes) {
      if (node.type !== "layer") continue;
      const temp = createCanvas(newW, newH);
      const ctx = temp.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(node.canvas, 0, 0, newW, newH);
      node.canvas.width = newW;
      node.canvas.height = newH;
      node.canvas.getContext("2d")!.drawImage(temp, 0, 0);
    }

    this._width = newW;
    this._height = newH;
    this._dirty = true;
  }

  /** Crop all layer canvases to the given rectangle. */
  cropAll(x: number, y: number, w: number, h: number): void {
    if (w <= 0 || h <= 0) return;
    const cx = Math.max(0, Math.round(x));
    const cy = Math.max(0, Math.round(y));
    const cw = Math.round(w);
    const ch = Math.round(h);

    for (const node of this.nodes) {
      if (node.type !== "layer") continue;
      const ctx = node.canvas.getContext("2d")!;
      const data = ctx.getImageData(cx, cy, cw, ch);
      node.canvas.width = cw;
      node.canvas.height = ch;
      node.canvas.getContext("2d")!.putImageData(data, 0, 0);
    }

    this._width = cw;
    this._height = ch;
    this._dirty = true;
  }

  /** Apply an arbitrary canvas transform to all layer canvases.
   *  The `transformFn` receives a source canvas and returns a new canvas
   *  with the transformed content. */
  transformAll(transformFn: (source: HTMLCanvasElement) => HTMLCanvasElement): void {
    let newW = this._width;
    let newH = this._height;

    for (const node of this.nodes) {
      if (node.type !== "layer") continue;
      const result = transformFn(node.canvas);
      node.canvas.width = result.width;
      node.canvas.height = result.height;
      node.canvas.getContext("2d")!.drawImage(result, 0, 0);
      // Use dimensions from the first transformed layer
      newW = result.width;
      newH = result.height;
    }

    this._width = newW;
    this._height = newH;
    this._dirty = true;
  }

  // ── Accessors ─────────────────────────────────────────────────────

  /** Get the currently active layer (not group), or null. */
  getActiveLayer(): (LayerData & { type: "layer" }) | null {
    if (!this.activeLayerId) return null;
    const n = this._findNode(this.activeLayerId);
    return n && n.type === "layer" ? n : null;
  }

  get dirty(): boolean {
    return this._dirty;
  }

  /** Force re-composite on next composite() call. */
  markDirty(): void {
    this._dirty = true;
  }

  // ── Private Helpers ───────────────────────────────────────────────

  private _findNode(id: string): LayerNode | undefined {
    return this.nodes.find((n) => n.id === id);
  }

  private _activeIndex(): number {
    if (!this.activeLayerId) return -1;
    return this.nodes.findIndex((n) => n.id === this.activeLayerId);
  }

  /** Composite all visible children of a group onto an isolated canvas. */
  private _compositeGroup(
    groupId: string,
    layerFilter?: { layerId: string; fn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void },
  ): HTMLCanvasElement | null {
    const children = this.nodes.filter((n) => n.parentId === groupId);
    if (children.length === 0) return null;

    const groupCanvas = createCanvas(this._width, this._height);
    const ctx = groupCanvas.getContext("2d")!;

    for (const child of children) {
      if (!child.visible) continue;

      if (child.type === "layer") {
        ctx.save();
        ctx.globalAlpha = child.opacity;
        ctx.globalCompositeOperation = child.blendMode;
        if (layerFilter && child.id === layerFilter.layerId) {
          const tmp = createCanvas(child.canvas.width, child.canvas.height);
          const tmpCtx = tmp.getContext("2d")!;
          tmpCtx.drawImage(child.canvas, 0, 0);
          layerFilter.fn(tmpCtx, tmp.width, tmp.height);
          ctx.drawImage(tmp, 0, 0);
        } else {
          ctx.drawImage(child.canvas, 0, 0);
        }
        ctx.restore();
      } else {
        // Nested group — recurse
        const nested = this._compositeGroup(child.id, layerFilter);
        if (nested) {
          ctx.save();
          ctx.globalAlpha = child.opacity;
          ctx.globalCompositeOperation = child.blendMode;
          ctx.drawImage(nested, 0, 0);
          ctx.restore();
        }
      }
    }

    return groupCanvas;
  }

  /** Remove all children of a group (recursively for nested groups). */
  private _removeGroupChildren(groupId: string): void {
    const children = this.nodes.filter((n) => n.parentId === groupId);
    for (const child of children) {
      if (child.type === "group") {
        this._removeGroupChildren(child.id);
      }
      const idx = this.nodes.indexOf(child);
      if (idx >= 0) this.nodes.splice(idx, 1);
    }
  }
}
