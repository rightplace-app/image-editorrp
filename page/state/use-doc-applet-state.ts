// applets/image-editor/src/state/use-doc-applet-state.ts
//
// Per-resource defineAppletState slot — keyed `image-editor:doc:<sessionId>`.
// Cascade-deletes with the resource. Mirrors the docs / rss-feed pattern.

import { useEffect, useRef } from "react";
import {
  createAppletStore,
  createCtxStorage,
  defineAppletState,
  type AppletCtx,
  type AppletStateApi,
} from "@rightplace/applet-sdk/v2";

import {
  viewportAtom,
  wpOriginAtom,
  pendingWpPublishAtom,
  activeToolAtom,
  drawSubToolAtom,
  annotateSubToolAtom,
  selectSubToolAtom,
} from "./atoms.js";

export function useDocAppletState(
  ctx: AppletCtx,
  /** `image-editor:doc:<sessionId>` */
  key: string,
): AppletStateApi {
  const stateRef = useRef<AppletStateApi | null>(null);
  if (stateRef.current == null) {
    const store = ctx.appletStore ?? createAppletStore();
    stateRef.current = defineAppletState({
      store,
      storage: createCtxStorage(ctx, { resourceId: ctx.resourceId ?? "" }),
      key,
      atoms: {
        viewport: viewportAtom,
        wpOrigin: wpOriginAtom,
        pendingWpPublish: pendingWpPublishAtom,
        activeTool: activeToolAtom,
        drawSubTool: drawSubToolAtom,
        annotateSubTool: annotateSubToolAtom,
        selectSubTool: selectSubToolAtom,
      },
      debounceMs: 5000,
    });
  }
  const state = stateRef.current;

  useEffect(() => {
    void state.hydrate();
    return () => { void state.dispose(); };
  }, [state]);

  return state;
}
