# Export an Image

Render the current layered project to a flat raster format (PNG / JPG / WEBP / AVIF) and save it as a flat copy.

## When to use this skill

- The user asks "export this as PNG" / "save a JPG copy" / "publish as WEBP".
- A workflow needs flat raster bytes for upload (WordPress media, email attachment, browser canvas).
- The user is finishing a project and wants to ship a deliverable separate from the `.rpimg` source.

## Steps

1. **Open the image.** Call `@rightplace/image-editor.openImage` with `{ path }`, the image’s path inside the Image Editor folder (the Resource’s `filePath`). The result is base64-encoded bytes.

2. **Pick format + parameters.**
   - **PNG** — lossless, alpha channel, ~5x file size of JPG. Default for screenshots / line art / any image with transparency.
   - **JPG** — lossy, no alpha. Default for photos. Pick quality 85 (default), 92 (premium), 70 (small).
   - **WEBP** — lossy + lossless modes, alpha channel, ~30% smaller than equivalent JPG/PNG. Default for web delivery.
   - **AVIF** — newer lossy, much smaller than WEBP for photographic content; broad-but-not-universal browser support.
   - Dimensions default to source; combine with the resize-image skill if you want to downscale first.

3. **Ask the user for the destination.** Don't auto-overwrite the source — exports go to a sibling path with `_export` suffix by default. Confirm overwrite if the chosen path exists.

4. **Save (panel-side).** Call `@rightplace/image-editor.saveImage` with `{ path, data }`, where `data` is the rendered bytes (a byte array or base64 text); it replaces the image in the Image Editor folder. To write anywhere else, use `saveImageWithDialog`, which asks the user where.

5. **Announce.** Call `@rightplace/image-editor.announceContentChanged` with `{ resourceId }` if the export wrote inside the resource's tracked folder.

6. **WordPress integration (optional).** When `wpOrigin` metadata indicates a linked WordPress media item:
   - `@rightplace/image-editor.replaceMedia` with `{ hostUuid, attachmentId, filePath, dataBase64 }` to put the rendered bytes in place of the media item. `hostUuid` is the WordPress site's Resource id; `filePath` gives the file name and does not authorize a filesystem read. At most about 12 MB. The method is default-disabled in the manifest, so confirm with the user first.
   - `@rightplace/image-editor.syncContent` with `{ hostUuid, originTable: "wp_media" }` to refresh the local mirror.

## Constraints

- JPG export of an image with transparency loses the alpha channel; warn the user.
- AVIF encoding is CPU-heavy on large images (5-30s); show a spinner.
- `openImage` and `saveImage` only reach images inside the Image Editor folder; an absolute path is refused. To bring an outside image in, the user picks it in the editor (`pickImage`).
- **Use ONLY `@rightplace/image-editor.*` tools.** Do NOT use built-in code execution (Python, Node, shell scripts), image generation (DALL-E, etc.), or any other tool outside the image editor applet. Every step must go through `rprp call @rightplace/image-editor.<method>`.
