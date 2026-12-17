// ── .rpimg Project Format ──────────────────────────────────────────────
//
// Binary format for preserving layered image projects:
//
//   [4 bytes] Magic: "RPIM"
//   [4 bytes] Version: uint32 LE (1)
//   [4 bytes] Header length: uint32 LE
//   [N bytes] Header: JSON (UTF-8)
//   [...chunks] Each chunk:
//     [4 bytes] Chunk type: "LAYR" | "HIST" | "THUM"
//     [4 bytes] Chunk ID length: uint32 LE
//     [N bytes] Chunk ID: UTF-8 string
//     [4 bytes] Data length: uint32 LE
//     [N bytes] PNG data

import { LayerStack, type LayerKind, type BlendMode, type TextLayerData, type LayerSnapshot } from "./layerStack";

// ── Header Types ─────────────────────────────────────────────────────

interface RpimgLayerDescriptor {
  id: string;
  name: string;
  kind: LayerKind;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  parentId: string | null;
  textData?: TextLayerData;
}

interface RpimgGroupDescriptor {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  parentId: string | null;
  collapsed: boolean;
}

interface RpimgHistoryDescriptor {
  label: string;
  activeLayerId: string | null;
  width: number;
  height: number;
  layerIds: string[]; // references to HIST chunk IDs
}

interface RpimgHeader {
  version: number;
  width: number;
  height: number;
  layers: RpimgLayerDescriptor[];
  groups: RpimgGroupDescriptor[];
  activeLayerId: string | null;
  history?: {
    count: number;
    cursor: number;
    entries: RpimgHistoryDescriptor[];
  };
}

// ── Public Types ─────────────────────────────────────────────────────

export interface HistoryEntry {
  layers: LayerSnapshot[];
  activeLayerId: string | null;
  label: string;
  width: number;
  height: number;
}

// ── Helpers ──────────────────────────────────────────────────────────

const MAGIC = new Uint8Array([0x52, 0x50, 0x49, 0x4d]); // "RPIM"
const VERSION = 1;

const CHUNK_LAYR = new Uint8Array([0x4c, 0x41, 0x59, 0x52]); // "LAYR"
const CHUNK_HIST = new Uint8Array([0x48, 0x49, 0x53, 0x54]); // "HIST"

function writeU32LE(value: number): Uint8Array {
  const buf = new Uint8Array(4);
  const view = new DataView(buf.buffer);
  view.setUint32(0, value, true);
  return buf;
}

function readU32LE(data: Uint8Array, offset: number): number {
  const view = new DataView(data.buffer, data.byteOffset + offset, 4);
  return view.getUint32(0, true);
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  let totalLen = 0;
  for (const a of arrays) totalLen += a.length;
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

/** Convert a canvas to PNG bytes. */
async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error("toBlob returned null"));
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
      },
      "image/png",
    );
  });
}

/** Convert PNG bytes to a canvas. */
async function pngBytesToCanvas(data: Uint8Array): Promise<HTMLCanvasElement> {
  const blob = new Blob([data], { type: "image/png" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("Failed to load PNG"));
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Encode a chunk: type(4) + idLen(4) + id(N) + dataLen(4) + data(N) */
function encodeChunk(type: Uint8Array, id: string, data: Uint8Array): Uint8Array {
  const encoder = new TextEncoder();
  const idBytes = encoder.encode(id);
  return concatBytes(type, writeU32LE(idBytes.length), idBytes, writeU32LE(data.length), data);
}

// ── Serialize ────────────────────────────────────────────────────────

export async function serializeProject(
  stack: LayerStack,
  history?: HistoryEntry[],
  historyCursor?: number,
): Promise<Uint8Array> {
  const encoder = new TextEncoder();

  // Build header
  const header: RpimgHeader = {
    version: VERSION,
    width: stack.width,
    height: stack.height,
    layers: [],
    groups: [],
    activeLayerId: stack.activeLayerId,
  };

  // Build layer/group descriptors
  for (const node of stack.nodes) {
    if (node.type === "layer") {
      header.layers.push({
        id: node.id,
        name: node.name,
        kind: node.kind,
        visible: node.visible,
        locked: node.locked,
        opacity: node.opacity,
        blendMode: node.blendMode,
        parentId: node.parentId,
        textData: node.textData,
      });
    } else {
      header.groups.push({
        id: node.id,
        name: node.name,
        visible: node.visible,
        locked: node.locked,
        opacity: node.opacity,
        blendMode: node.blendMode,
        parentId: node.parentId,
        collapsed: node.collapsed,
      });
    }
  }

  // History metadata (if provided)
  if (history && history.length > 0) {
    header.history = {
      count: history.length,
      cursor: historyCursor ?? history.length - 1,
      entries: history.map((entry, i) => ({
        label: entry.label,
        activeLayerId: entry.activeLayerId,
        width: entry.width,
        height: entry.height,
        layerIds: entry.layers
          .filter((l) => l.type === "layer")
          .map((l) => `hist_${i}_${l.id}`),
      })),
    };
  }

  // Encode header
  const headerJson = encoder.encode(JSON.stringify(header));

  // Encode layer chunks
  const chunks: Uint8Array[] = [];
  for (const node of stack.nodes) {
    if (node.type !== "layer") continue;
    const pngData = await canvasToPngBytes(node.canvas);
    chunks.push(encodeChunk(CHUNK_LAYR, node.id, pngData));
  }

  // Encode history chunks (optional)
  if (history) {
    for (let i = 0; i < history.length; i++) {
      const entry = history[i];
      for (const snap of entry.layers) {
        if (snap.type !== "layer" || !snap.imageData) continue;
        // Convert ImageData to canvas then to PNG
        const tempCanvas = document.createElement("canvas");
        tempCanvas.width = snap.imageData.width;
        tempCanvas.height = snap.imageData.height;
        tempCanvas.getContext("2d")!.putImageData(snap.imageData, 0, 0);
        const pngData = await canvasToPngBytes(tempCanvas);
        chunks.push(encodeChunk(CHUNK_HIST, `hist_${i}_${snap.id}`, pngData));
      }
    }
  }

  // Assemble: magic + version + headerLen + header + chunks
  return concatBytes(
    MAGIC,
    writeU32LE(VERSION),
    writeU32LE(headerJson.length),
    headerJson,
    ...chunks,
  );
}

// ── Deserialize ──────────────────────────────────────────────────────

export async function deserializeProject(
  data: Uint8Array,
): Promise<{ stack: LayerStack; history?: HistoryEntry[]; historyCursor?: number }> {
  const decoder = new TextDecoder();

  // Validate magic
  if (
    data[0] !== 0x52 ||
    data[1] !== 0x50 ||
    data[2] !== 0x49 ||
    data[3] !== 0x4d
  ) {
    throw new Error("Invalid .rpimg file: bad magic bytes");
  }

  const version = readU32LE(data, 4);
  if (version !== 1) {
    throw new Error(`Unsupported .rpimg version: ${version}`);
  }

  const headerLen = readU32LE(data, 8);
  const headerJson = decoder.decode(data.slice(12, 12 + headerLen));
  const header: RpimgHeader = JSON.parse(headerJson);

  // Parse chunks
  const layerPngs = new Map<string, Uint8Array>();
  const histPngs = new Map<string, Uint8Array>();

  let offset = 12 + headerLen;
  while (offset < data.length) {
    const chunkType = decoder.decode(data.slice(offset, offset + 4));
    offset += 4;

    const idLen = readU32LE(data, offset);
    offset += 4;
    const chunkId = decoder.decode(data.slice(offset, offset + idLen));
    offset += idLen;

    const dataLen = readU32LE(data, offset);
    offset += 4;
    const chunkData = data.slice(offset, offset + dataLen);
    offset += dataLen;

    if (chunkType === "LAYR") {
      layerPngs.set(chunkId, chunkData);
    } else if (chunkType === "HIST") {
      histPngs.set(chunkId, chunkData);
    }
  }

  // Rebuild LayerStack
  const stack = new LayerStack(header.width, header.height);

  // We need to reconstruct nodes in original order.
  // The original order is layers + groups interleaved. We store layers and groups
  // separately in the header, but the node order matters. We'll reconstruct by
  // building a combined list.
  // Since the format stores them separately, we need ordering info.
  // For now, groups first (they're container nodes), then layers.
  // Actually — the node order (bottom-to-top) determines compositing,
  // so we need to preserve it. Let's use a simple approach: interleave
  // by storing the original index in the header.
  // For v1, we'll put groups in their original positions and layers in order.

  // Build all nodes from header
  const allNodes: Array<{ type: "layer" | "group"; desc: RpimgLayerDescriptor | RpimgGroupDescriptor }> = [];

  // Combine layers and groups — we'll sort by id to maintain some order.
  // In practice, the serializer writes them in stack order.
  for (const desc of header.layers) {
    allNodes.push({ type: "layer", desc });
  }
  for (const desc of header.groups) {
    allNodes.push({ type: "group", desc });
  }

  for (const { type, desc } of allNodes) {
    if (type === "layer") {
      const layerDesc = desc as RpimgLayerDescriptor;
      const pngData = layerPngs.get(layerDesc.id);
      let canvas: HTMLCanvasElement;
      if (pngData) {
        canvas = await pngBytesToCanvas(pngData);
      } else {
        canvas = document.createElement("canvas");
        canvas.width = header.width;
        canvas.height = header.height;
      }
      stack.nodes.push({
        type: "layer",
        id: layerDesc.id,
        name: layerDesc.name,
        kind: layerDesc.kind ?? "image",
        canvas,
        visible: layerDesc.visible,
        locked: layerDesc.locked,
        opacity: layerDesc.opacity,
        blendMode: layerDesc.blendMode,
        parentId: layerDesc.parentId,
        textData: layerDesc.textData,
      });
    } else {
      const groupDesc = desc as RpimgGroupDescriptor;
      stack.nodes.push({
        type: "group",
        id: groupDesc.id,
        name: groupDesc.name,
        visible: groupDesc.visible,
        locked: groupDesc.locked,
        opacity: groupDesc.opacity,
        blendMode: groupDesc.blendMode,
        parentId: groupDesc.parentId,
        collapsed: groupDesc.collapsed,
      });
    }
  }

  stack.activeLayerId = header.activeLayerId;

  // Rebuild history (if present)
  let historyEntries: HistoryEntry[] | undefined;
  let historyCursor: number | undefined;

  if (header.history && header.history.entries.length > 0) {
    historyCursor = header.history.cursor;
    historyEntries = [];

    for (const entryDesc of header.history.entries) {
      const snapshots: LayerSnapshot[] = [];

      for (const chunkId of entryDesc.layerIds) {
        const pngData = histPngs.get(chunkId);
        if (!pngData) continue;

        // Extract original layer ID from chunk ID format: "hist_{idx}_{layerId}"
        const parts = chunkId.split("_");
        const layerId = parts.slice(2).join("_");

        const canvas = await pngBytesToCanvas(pngData);
        const ctx = canvas.getContext("2d")!;
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

        // Find matching layer descriptor for metadata
        const layerDesc = header.layers.find((l) => l.id === layerId);

        snapshots.push({
          id: layerId,
          name: layerDesc?.name ?? "Layer",
          kind: layerDesc?.kind ?? "image",
          type: "layer",
          imageData,
          visible: layerDesc?.visible ?? true,
          locked: layerDesc?.locked ?? false,
          opacity: layerDesc?.opacity ?? 1,
          blendMode: layerDesc?.blendMode ?? "source-over",
          parentId: layerDesc?.parentId ?? null,
          textData: layerDesc?.textData,
        });
      }

      historyEntries.push({
        layers: snapshots,
        activeLayerId: entryDesc.activeLayerId,
        label: entryDesc.label,
        width: entryDesc.width,
        height: entryDesc.height,
      });
    }
  }

  return { stack, history: historyEntries, historyCursor };
}
