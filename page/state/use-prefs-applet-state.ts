// applets/image-editor/src/state/use-prefs-applet-state.ts
//
// Global tool-prefs defineAppletState slot — keyed `image-editor:prefs`.
// NO resourceId — same row shared across every image-editor instance so
// brush color / shape stroke etc. carry across documents like a real
// editor app.

import { useEffect, useRef } from "react";
import {
  createAppletStore,
  createCtxStorage,
  defineAppletState,
  type AppletCtx,
  type AppletStateApi,
} from "@rightplace/applet-sdk/v2";

import {
  brushPrefsAtom,
  shapePrefsAtom,
  annotatePrefsAtom,
  textPrefsAtom,
  selectPrefsAtom,
  fillPrefsAtom,
  gradientPrefsAtom,
} from "./atoms.js";

export function usePrefsAppletState(ctx: AppletCtx): AppletStateApi {
  const stateRef = useRef<AppletStateApi | null>(null);
  if (stateRef.current == null) {
    const store = ctx.appletStore ?? createAppletStore();
    stateRef.current = defineAppletState({
      store,
      // Global — empty scope dims (no resourceId / paneId / tabId).
      storage: createCtxStorage(ctx, {}),
      key: "image-editor:prefs",
      atoms: {
        brush: brushPrefsAtom,
        shape: shapePrefsAtom,
        annotate: annotatePrefsAtom,
        text: textPrefsAtom,
        select: selectPrefsAtom,
        fill: fillPrefsAtom,
        gradient: gradientPrefsAtom,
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
