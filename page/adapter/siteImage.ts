// An image of a WordPress site's media library, opened from there ("Open in Image Editor").

import type { AppletCtx } from "@rightplace/applet-sdk/v2";

/** What the media library hands over; the file itself is read here, a seed is too small for it. */
export interface SiteImageOrigin {
  resourceId: string;
  attachmentId: number;
  sourceUrl: string;
  name: string;
}

export function siteImageOf(seed: unknown): SiteImageOrigin | null {
  const o = (seed as { wpOrigin?: Partial<SiteImageOrigin> } | null | undefined)?.wpOrigin;
  return o && typeof o.resourceId === "string" && Number.isSafeInteger(o.attachmentId) && typeof o.sourceUrl === "string" && o.sourceUrl
    && typeof o.name === "string" && o.name
    ? { resourceId: o.resourceId, attachmentId: o.attachmentId as number, sourceUrl: o.sourceUrl, name: o.name }
    : null;
}

/** The backend asks the WordPress Applet, which answers in parts whose texts join into the file's. */
export async function readSiteImage(ctx: AppletCtx, file: { resourceId: string; sourceUrl: string; name: string }): Promise<string> {
  const read = ctx.methods["@rightplace/image-editor.readSiteImage"];
  const operationId = ctx.uuid();
  let text = "";
  for (let offset = 0; ;) {
    const part = await read({ hostUuid: file.resourceId, sourceUrl: file.sourceUrl, name: file.name, operationId, offset }) as { base64?: unknown; nextOffset?: unknown; done?: unknown };
    if (typeof part?.base64 !== "string" || typeof part.nextOffset !== "number" || (!part.done && part.nextOffset <= offset)) {
      throw new Error(`${file.name} could not be read`);
    }
    text += part.base64;
    if (part.done) return text;
    offset = part.nextOffset;
  }
}
