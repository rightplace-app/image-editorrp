// HostMethodAdapter — routes image-editor business verbs to the
// `@rightplace/image-editor.<verb>` host wrappers. Each backend wrapper
// hides the underlying fs / notify / wp primitive — the frontend never
// references those directly.

import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { createHostMethodAdapter } from "@rightplace/applet-sdk/v2";

import type { ImageEditorDataSource } from "./types.js";

export function buildAdapter(ctx: AppletCtx): ImageEditorDataSource {
  return createHostMethodAdapter<ImageEditorDataSource>(ctx, {
    openImage: "@rightplace/image-editor.openImage",
    saveImage: "@rightplace/image-editor.saveImage",
    saveImageWithDialog: "@rightplace/image-editor.saveImageWithDialog",
    announceContentChanged: "@rightplace/image-editor.announceContentChanged",
    stageRenderedImageChunk: "@rightplace/image-editor.stageRenderedImageChunk",
    replaceMedia: "@rightplace/image-editor.replaceMedia",
    syncContent: "@rightplace/image-editor.syncContent",
  });
}

// Legacy class-style export retained for any callers that still want
// `new HostMethodAdapter(ctx)`. Delegates to the factory.
export class HostMethodAdapter implements ImageEditorDataSource {
  private d: ImageEditorDataSource;
  constructor(ctx: AppletCtx) {
    this.d = buildAdapter(ctx);
  }
  openImage(a: { path: string; basePath: string }) { return this.d.openImage(a); }
  saveImage(a: { path: string; basePath: string; data: number[] }) { return this.d.saveImage(a); }
  saveImageWithDialog(a: Parameters<ImageEditorDataSource["saveImageWithDialog"]>[0]) { return this.d.saveImageWithDialog(a); }
  announceContentChanged(a: { resourceId: string }) { return this.d.announceContentChanged(a); }
  stageRenderedImageChunk(a: Parameters<ImageEditorDataSource["stageRenderedImageChunk"]>[0]) { return this.d.stageRenderedImageChunk(a); }
  replaceMedia(a: Parameters<ImageEditorDataSource["replaceMedia"]>[0]) { return this.d.replaceMedia(a); }
  syncContent(a: { hostUuid: string; originTable: string; fields?: unknown }) { return this.d.syncContent(a); }
}
