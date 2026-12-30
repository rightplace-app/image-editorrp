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
  /** Read an image of a WordPress site's media library, through the site's own Applet, as base64. */
  readSiteImage(args: { resourceId: string; sourceUrl: string; name: string }): Promise<string>;
  /** Read an image of a Local Folder, through that Applet, as base64. `hostUuid` is the folder's Resource. */
  readFolderImage(args: { hostUuid: string; folder: string; path: string }): Promise<string>;
  /** Save the edited image over its file in the Local Folder; with `expectedSha256`, not over a file that changed since. */
  writeFolderImage(args: { hostUuid: string; folder: string; path: string; dataBase64: string; expectedSha256?: string }): Promise<null>;
  /** Replace a WordPress media attachment with a new file. */
  replaceMedia(args: {
    /** The site. Not `resourceId`: in a page's call that is the Resource the call runs on. */
    hostUuid: string;
    attachmentId: number;
    /** The file name; its extension says the type. */
    filePath: string;
    dataBase64: string;
  }): Promise<unknown>;
  /** Trigger a WordPress content-sync for a specific origin table. */
  syncContent(args: {
    hostUuid: string;
    originTable: string;
    fields?: unknown;
  }): Promise<unknown>;
}
