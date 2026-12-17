import type { AppletCtx } from "@rightplace/applet-sdk/v2";

import { HostMethodAdapter } from "./HostMethodAdapter.js";
import type { ImageEditorDataSource } from "./types.js";

export type { ImageEditorDataSource } from "./types.js";

export function createImageEditorDataSource(ctx: AppletCtx): ImageEditorDataSource {
  return new HostMethodAdapter(ctx);
}
