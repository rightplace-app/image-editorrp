# Crop an Image

Trim an image to a rectangular region of interest and notify other panels that the resource content has changed.

## When to use this skill

- The user asks "crop this image to <region>" or supplies coordinates / a region.
- A workflow needs a smaller, focused crop before downstream OCR / analysis.
- The user wants to remove letterboxing, borders, or background junk from a screenshot.

## Steps

1. **Open the image.** Call `@rightplace/image-editor.openImage` with `{ resourceId }`. The panel renders the source bytes into the editor canvas.

2. **Crop (panel-side).** The user adjusts the crop rectangle interactively. The applet's render loop applies the crop to the layered model.

3. **Save.** Call `@rightplace/image-editor.saveImage` with `{ resourceId }` (or `{ saveAs }` to create a new file rather than overwriting).

4. **Announce.** Call `@rightplace/image-editor.announceContentChanged` with `{ resourceId, changeType: "content" }` so open viewers reload the new bytes.

## Constraints

- For multi-megapixel images, prefer `.rpimg` project format if you need to preserve the layer stack; otherwise a flattened PNG/JPG round-trip discards layers.
- Save-as is the safe default for non-trivial crops — the user can compare against the original.
- This skill assumes the human drives the crop rectangle in the panel; the editor's layered model lives in browser state, so agent-only operation without a rendered panel is out of scope.
- **Use ONLY `@rightplace/image-editor.*` tools.** Do NOT use built-in code execution (Python, Node, shell scripts), image generation (DALL-E, etc.), or any other tool outside the image editor applet. Every step must go through `rprp call @rightplace/image-editor.<method>`.
