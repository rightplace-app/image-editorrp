// Image-editor data source — business-named verbs, no fs.* leaks.
// Each method maps 1:1 to an `@rightplace/image-editor.<verb>` host
// wrapper that hides the underlying fs / notify / wp primitive.

/** An image copied into the Resource's folder: `path` is inside the folder. */
export interface ImportedImage {
  path: string;
  name: string;
}

export interface ImageEditorDataSource {
  /** Read the Resource's image (a path inside the Image Editor folder) as base64 bytes. */
  openImage(args: { path: string; basePath?: string }): Promise<string>;
  /** Write canvas bytes (PNG/JPG/WEBP/.rpimg) over the Resource's image in its folder. */
  saveImage(args: { path: string; basePath?: string; data: number[] | string }): Promise<void>;
  /** Copy an image into the Image Editor folder and make it the Resource's image. */
  importImage(args: { name: string; data: number[] | string }): Promise<ImportedImage>;
  /** Copy the first image of a desktop drop into the folder (null: no image in the drop). */
  importDrop(args: { receiptId: string }): Promise<ImportedImage | null>;
  /** System file picker; the picked image is copied into the folder (null: cancelled). */
  pickImage(args: Record<string, never>): Promise<ImportedImage | null>;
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
