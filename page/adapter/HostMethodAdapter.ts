// HostMethodAdapter — routes image-editor business verbs to the
// `@rightplace/image-editor.<verb>` host wrappers. Each backend wrapper
// hides the underlying fs / notify / wp primitive — the frontend never
// references those directly.

import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { createHostMethodAdapter } from "@rightplace/applet-sdk/v2";

import type { ImageEditorDataSource, ImportedImage } from "./types.js";
import { readSiteImage } from "./siteImage.js";

export function buildAdapter(ctx: AppletCtx): ImageEditorDataSource {
  const verbs = createHostMethodAdapter<Omit<ImageEditorDataSource, "importDrop" | "readSiteImage">>(ctx, {
    openImage: "@rightplace/image-editor.openImage",
    saveImage: "@rightplace/image-editor.saveImage",
    saveImageWithDialog: "@rightplace/image-editor.saveImageWithDialog",
    importImage: "@rightplace/image-editor.importImage",
    pickImage: "@rightplace/image-editor.pickImage",
    announceContentChanged: "@rightplace/image-editor.announceContentChanged",
    replaceMedia: "@rightplace/image-editor.replaceMedia",
    syncContent: "@rightplace/image-editor.syncContent",
    readFolderImage: "@rightplace/image-editor.readFolderImage",
    writeFolderImage: "@rightplace/image-editor.writeFolderImage",
  });
  return {
    ...verbs,
    readSiteImage: (args) => readSiteImage(ctx, args),
    // The drop receipt travels as a file source so the backend may claim it.
    importDrop: (args) =>
      ctx.methods["@rightplace/image-editor.importDrop"](args, {
        fileSources: [{ kind: "native-drop", receiptId: args.receiptId }],
      }) as Promise<ImportedImage | null>,
  };
}

// Legacy class-style export retained for any callers that still want
// `new HostMethodAdapter(ctx)`. Delegates to the factory.
export class HostMethodAdapter implements ImageEditorDataSource {
  private d: ImageEditorDataSource;
  constructor(ctx: AppletCtx) {
    this.d = buildAdapter(ctx);
  }
  openImage(a: { path: string; basePath?: string }) { return this.d.openImage(a); }
  saveImage(a: { path: string; basePath?: string; data: number[] | string }) { return this.d.saveImage(a); }
  importImage(a: { name: string; data: number[] | string }) { return this.d.importImage(a); }
  importDrop(a: { receiptId: string }) { return this.d.importDrop(a); }
  pickImage(a: Record<string, never>) { return this.d.pickImage(a); }
  saveImageWithDialog(a: Parameters<ImageEditorDataSource["saveImageWithDialog"]>[0]) { return this.d.saveImageWithDialog(a); }
  announceContentChanged(a: { resourceId: string }) { return this.d.announceContentChanged(a); }
  readSiteImage(a: Parameters<ImageEditorDataSource["readSiteImage"]>[0]) { return this.d.readSiteImage(a); }
  readFolderImage(a: Parameters<ImageEditorDataSource["readFolderImage"]>[0]) { return this.d.readFolderImage(a); }
  writeFolderImage(a: Parameters<ImageEditorDataSource["writeFolderImage"]>[0]) { return this.d.writeFolderImage(a); }
  replaceMedia(a: Parameters<ImageEditorDataSource["replaceMedia"]>[0]) { return this.d.replaceMedia(a); }
  syncContent(a: { hostUuid: string; originTable: string; fields?: unknown }) { return this.d.syncContent(a); }
}
