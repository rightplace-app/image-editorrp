// Bundle-local stubs for host atoms used by the image editor.
// `imageEditorInfoAtom` reflects the right-panel "selected file" pane —
// not relevant in the bundle (no cross-pane sidebar), so this is just a
// no-op atom kept for type compatibility.

import { atom } from "jotai";

export interface ImageEditorInfo {
  filePath: string | null;
  resourceId?: string;
}

export const imageEditorInfoAtom = atom<ImageEditorInfo | null>(null);

export const rightPanelOpenAtom = atom<boolean>(false);

export const metaPageSubTabAtom = atom<string>("info");
