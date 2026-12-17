// Durable copy of the opened image source for tab remounts.
//
// A tool tab has no Resource-backed file path that Core can read again, and a
// file picked through the page's <input type="file"> exposes only its name
// and bytes. Keep the original bytes in Applet State (split into rows under
// the 10 MiB per-row limit) so a cold remount or app restart can show the same
// image again without asking for the file a second time.

import type { AppletCtx } from "@rightplace/applet-sdk/v2";

const CHUNK_CHARS = 3 * 1024 * 1024;
const KEY_PREFIX = "image-editor:source";

export interface PersistedImageSource {
  name: string;
  kind: "image" | "rpimg";
  dataBase64: string;
}

interface SourceMeta {
  generation: string;
  name: string;
  kind: "image" | "rpimg";
  chunks: number;
  length: number;
}

const metaKey = (sessionId: string) => `${KEY_PREFIX}:${sessionId}:meta`;
const chunkKey = (sessionId: string, generation: string, index: number) =>
  `${KEY_PREFIX}:${sessionId}:${generation}:${index}`;

async function readMeta(ctx: AppletCtx, sessionId: string): Promise<SourceMeta | null> {
  const state = ctx.sdk.appletState;
  if (!state) return null;
  const raw = await state.get({ scopeKey: metaKey(sessionId) });
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SourceMeta> | null;
    if (
      !parsed ||
      typeof parsed.generation !== "string" ||
      typeof parsed.name !== "string" ||
      (parsed.kind !== "image" && parsed.kind !== "rpimg") ||
      !Number.isInteger(parsed.chunks) ||
      (parsed.chunks ?? 0) < 1 ||
      !Number.isInteger(parsed.length) ||
      (parsed.length ?? 0) < 0
    ) {
      return null;
    }
    return parsed as SourceMeta;
  } catch {
    return null;
  }
}

async function clearGeneration(
  ctx: AppletCtx,
  sessionId: string,
  meta: SourceMeta | null,
): Promise<void> {
  const state = ctx.sdk.appletState;
  if (!state || !meta) return;
  await Promise.all(
    Array.from({ length: meta.chunks }, (_, index) =>
      state.set({ scopeKey: chunkKey(sessionId, meta.generation, index), valueJson: "null" }).catch(() => {}),
    ),
  );
}

export async function persistImageSource(
  ctx: AppletCtx,
  sessionId: string,
  source: PersistedImageSource,
): Promise<void> {
  const state = ctx.sdk.appletState;
  if (!state) return;
  const previous = await readMeta(ctx, sessionId).catch(() => null);
  const generation = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const chunks: string[] = [];
  for (let offset = 0; offset < source.dataBase64.length; offset += CHUNK_CHARS) {
    chunks.push(source.dataBase64.slice(offset, offset + CHUNK_CHARS));
  }
  if (chunks.length === 0) chunks.push("");
  for (let index = 0; index < chunks.length; index += 1) {
    await state.set({
      scopeKey: chunkKey(sessionId, generation, index),
      valueJson: JSON.stringify(chunks[index]),
    });
  }
  const meta: SourceMeta = {
    generation,
    name: source.name,
    kind: source.kind,
    chunks: chunks.length,
    length: source.dataBase64.length,
  };
  await state.set({ scopeKey: metaKey(sessionId), valueJson: JSON.stringify(meta) });
  if (previous && previous.generation !== generation) {
    await clearGeneration(ctx, sessionId, previous);
  }
}

export async function loadImageSource(
  ctx: AppletCtx,
  sessionId: string,
): Promise<PersistedImageSource | null> {
  const state = ctx.sdk.appletState;
  if (!state) return null;
  const meta = await readMeta(ctx, sessionId);
  if (!meta) return null;
  const parts: string[] = [];
  for (let index = 0; index < meta.chunks; index += 1) {
    const raw = await state.get({ scopeKey: chunkKey(sessionId, meta.generation, index) });
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as unknown;
      if (typeof value !== "string") return null;
      parts.push(value);
    } catch {
      return null;
    }
  }
  const dataBase64 = parts.join("");
  if (dataBase64.length !== meta.length) return null;
  return { name: meta.name, kind: meta.kind, dataBase64 };
}

export async function clearImageSource(ctx: AppletCtx, sessionId: string): Promise<void> {
  const state = ctx.sdk.appletState;
  if (!state) return;
  const meta = await readMeta(ctx, sessionId).catch(() => null);
  if (!meta) return;
  await clearGeneration(ctx, sessionId, meta);
  await state.set({ scopeKey: metaKey(sessionId), valueJson: "null" });
}
