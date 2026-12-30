// "Save as resource" for a picture open in the Image Editor tool. The picture is too large for a hand-over:
// the tool names the copy it keeps in Applet State (imageSourcePersistence.ts), and the new Resource puts
// that picture in its own folder. Where the picture came from stays as it is.

import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { loadImageSource, type PersistedImageSource } from "./imageSourcePersistence.js";

/** The copy with the person's changes, beside the picture as it was opened. */
export const workKey = (sessionId: string) => `${sessionId}:work`;

export interface ToolSession { picture: { copy: string } }

export const sessionOfPicture = (copy: string): ToolSession => ({ picture: { copy } });

/** The copy a tool of this Applet names, or null for any other hand-over. */
export function pictureOf(seed: unknown): string | null {
  const copy = (seed as { picture?: { copy?: unknown } } | null | undefined)?.picture?.copy;
  return typeof copy === "string" && /^tool:[^\s]{1,300}$/.test(copy) ? copy : null;
}

/** A changed picture is kept with its layers, as a project. */
export const projectName = (name: string) => `${name.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, "") || "image"}.rpimg`;

/** The kept picture, or an error that names nothing private. */
export async function takePicture(ctx: AppletCtx, copy: string): Promise<PersistedImageSource> {
  const found = await loadImageSource(ctx, copy);
  if (!found) throw new Error("The picture of the tool's tab is no longer available.");
  return found;
}
