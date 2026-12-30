// An image of a Local Folder, opened from there ("Edit in Image Editor").

/** What the folder hands over; the file itself is read here, a seed is too small for it. */
export interface FolderImageOrigin {
  /** The Local Folder's Resource. */
  resourceId: string;
  /** The folder's own path and the image's, as that Resource knows them. */
  folder: string;
  path: string;
  name: string;
}

export function folderImageOf(seed: unknown): FolderImageOrigin | null {
  const o = (seed as { folderImage?: Partial<FolderImageOrigin> } | null | undefined)?.folderImage;
  const text = (value: unknown): value is string => typeof value === "string" && value !== "";
  if (!o || !text(o.resourceId) || !text(o.folder) || !text(o.path)) return null;
  // The name comes from the path, so what is checked and shown is the file that is written.
  const name = o.path.split(/[\\/]/).pop();
  return name ? { resourceId: o.resourceId, folder: o.folder, path: o.path, name } : null;
}

/** Whether the editor writes this kind of file. Saving another one would put PNG bytes under its name. */
export function canSaveOver(name: string): boolean {
  return /\.(png|jpe?g|webp)$/i.test(name);
}
