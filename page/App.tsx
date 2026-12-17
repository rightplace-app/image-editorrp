// applets/image-editor/src/App.tsx
//
// Applet shell — sets up two `defineAppletState` slots and wraps
// `ImageEditorPage` in their nested Providers.
//
//   docState   — per-resource snapshot, key `image-editor:doc:<sessionId>`
//   prefsState — global user prefs, key `image-editor:prefs`
//
// `filePath`, `showRulers`, and per-section collapse states use
// `useStatefulId` (Pattern A) directly inside `ImageEditorPage` and
// don't need a Provider wrap.

import { useMemo } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

import { createImageEditorDataSource } from "./adapter/index.js";
import ImageEditorPage from "./pages/ImageEditorPage.js";
import { useDocAppletState } from "./state/use-doc-applet-state.js";
import { usePrefsAppletState } from "./state/use-prefs-applet-state.js";

interface Props {
  ctx: AppletCtx;
}

export default function App({ ctx }: Props) {
  const adapter = useMemo(() => createImageEditorDataSource(ctx), [ctx]);
  const sessionId = ctx.resourceId ?? "image-editor";
  const docState = useDocAppletState(ctx, `image-editor:doc:${sessionId}`);
  const prefsState = usePrefsAppletState(ctx);
  return (
    <docState.Provider>
      <prefsState.Provider>
        <ImageEditorPage
          ctx={ctx}
          adapter={adapter}
          docState={docState}
          prefsState={prefsState}
        />
      </prefsState.Provider>
    </docState.Provider>
  );
}
