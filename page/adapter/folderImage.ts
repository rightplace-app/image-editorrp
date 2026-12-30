// An image of a Local Folder, opened from there. The seed is the one every tool gets for a file:
// `{ file: { appletId, resourceId, folder, path, name } }`; `appletId` holds the folder.

/** What the folder hands over; the file itself is read here, a seed is too small for it. */
export interface FolderImageOrigin {
  /** The Local Folder's Resource. */
  resourceId: string;
  /** The folder's own path and the image's, as that Resource knows them. */
  folder: string;
  path: string;
  name: string;
  /** The file as it was read or last saved here, so Save does not cover a change made elsewhere. */
  sha256?: string;
  /** The file changed while it was open here: only a Save by the person may replace it. */
  conflict?: true;
}

export async function sha256OfBase64(base64: string): Promise<string> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Core's refusal of a write whose file is another one now. */
export function changedOnDisk(error: unknown): boolean {
  return String((error as { message?: unknown } | null)?.message ?? error).includes("changed on disk");
}

export function folderImageOf(seed: unknown): FolderImageOrigin | null {
  const o = (seed as { file?: Partial<FolderImageOrigin> & { appletId?: unknown } } | null | undefined)?.file;
  const text = (value: unknown): value is string => typeof value === "string" && value !== "";
  if (!o || o.appletId !== "@rightplace/local-folder" || !text(o.resourceId) || !text(o.folder) || !text(o.path)) return null;
  // The name comes from the path, so what is checked and shown is the file that is written.
  const name = o.path.split(/[\\/]/).pop();
  return name ? { resourceId: o.resourceId, folder: o.folder, path: o.path, name } : null;
}

/** Whether the editor writes this kind of file. Saving another one would put PNG bytes under its name. */
export function canSaveOver(name: string): boolean {
  return /\.(png|jpe?g|webp)$/i.test(name);
}
