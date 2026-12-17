// Image-editor data source — business-named verbs, no fs.* leaks.
// Each method maps 1:1 to an `@rightplace/image-editor.<verb>` host
// wrapper that hides the underlying fs / notify / wp primitive.

export interface ImageEditorDataSource {
  /** Read an image file as base64 bytes for loading into the canvas. */
  openImage(args: { path: string; basePath: string }): Promise<string>;
  /** Save canvas bytes (PNG/JPG/WEBP/.rpimg) to disk. */
  saveImage(args: { path: string; basePath: string; data: number[] }): Promise<void>;
  /** Show the system Save dialog and write the bytes through the chosen file's lease. */
  saveImageWithDialog(args: { defaultFileName?: string; defaultDirectory?: string; filters?: Array<{ name: string; extensions: string[] }>; data: number[] }): Promise<{ path: string; name?: string } | null>;
  /** Tell other windows this resource's content changed so they refetch. */
  announceContentChanged(args: { resourceId: string }): Promise<void>;
  /** Stage one bounded part of an immutable rendered image snapshot. */
  stageRenderedImageChunk(args: {
    operationId: string;
    fileName: string;
    byteLength: number;
    contentDigest: string;
    offset: number;
    dataBase64: string;
  }): Promise<{
    artifactId: string;
    bytesWritten: number;
    complete: boolean;
    artifact?: { artifactId: string; operationId: string; fileName: string; byteLength: number; contentDigest: string };
  }>;
  /** Replace a WordPress media attachment with a new file. */
  replaceMedia(args: {
    resourceId: string;
    attachmentId: number;
    filePath: string;
    artifactId?: string;
    dataBase64?: string;
    operationId?: string;
    contentDigest?: string;
  }): Promise<unknown>;
  /** Trigger a WordPress content-sync for a specific origin table. */
  syncContent(args: {
    hostUuid: string;
    originTable: string;
    fields?: unknown;
  }): Promise<unknown>;
}
