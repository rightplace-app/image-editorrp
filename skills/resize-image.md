# Resize an Image

Scale an image to new dimensions (width / height in pixels) and persist the resized bytes.

## When to use this skill

- The user asks "make this image smaller" / "resize to 800x600" / "down-sample for the web".
- A workflow needs uniform thumbnail dimensions before posting to WordPress.
- The user wants to bring oversized screenshots within an email-attachment size budget.

## Steps

1. **Confirm parameters** with the user:
   - **New dimensions.** Common targets: 1920x1080, 1280x720, 800x600, 256x256 (icon).
   - **Aspect handling.** Lock aspect (fills one axis), stretch (free aspect), or letterbox (fits with bars).
   - **Format.** PNG for lossless / transparency; JPG quality 85 for photos; WEBP quality 80 for web.

2. **Open the image.** Call `@rightplace/image-editor.openImage` with `{ resourceId }`. The panel renders the source.

3. **Resize (panel-side).** The applet runs the bilinear / lanczos sampler against the in-memory layered model.

4. **Save.** Call `@rightplace/image-editor.saveImage` with `{ resourceId }` (or `{ saveAs }` for a `_resized` / `_800x600` variant — recommended unless the user explicitly asks to overwrite).

5. **Announce.** Call `@rightplace/image-editor.announceContentChanged` with `{ resourceId }` to refresh viewers.

## Constraints

- Up-scaling beyond ~2x of source produces visible artefacts; warn the user.
- JPG quality below 60 produces visible blocking; default to 85.
- Don't resize without confirming dimensions — irreversible if you overwrite the source.
- Animated GIFs are not supported by the resizer; stop and tell the user.
- **Use ONLY `@rightplace/image-editor.*` tools.** Do NOT use built-in code execution (Python, Node, shell scripts), image generation (DALL-E, etc.), or any other tool outside the image editor applet. Every step must go through `rprp call @rightplace/image-editor.<method>`.
