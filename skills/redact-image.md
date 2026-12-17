# Redact an Image

Cover sensitive regions of an image with solid fills, pixelation, or blur to prevent information disclosure.

## When to use this skill

- The user asks "hide this face" / "blur the licence plate" / "redact the email address" / "cover that text".
- A workflow needs PII removal before sharing screenshots externally or publishing to the web.
- The user wants to obscure specific rectangular regions while keeping the rest of the image intact.

## Steps

1. **Open the image.** Call `@rightplace/image-editor.openImage` with `{ resourceId }`. Note the `width` and `height` from the response to validate coordinates.

2. **Identify regions to redact.** The user provides either:
   - Pixel coordinates: `{ x, y, w, h }` for each region.
   - A description ("the email in the top-right corner") — estimate coordinates from the image dimensions and ask the user to confirm before applying.

3. **Choose redaction method.** Each has different security properties:

   | Method | Tool | Security | Visual |
   |---|---|---|---|
   | **Solid fill** | `drawRect` with opaque `fillColor` | Irreversible — original pixels destroyed | Clean black/grey box |
   | **Pixelate** | `pixelateRegion` | Reversible risk at low `blockSize` — use 15+ | Mosaic pattern |
   | **Blur** | `blurRegion` | Reversible risk at low `strength` — use 80+ | Smooth smear |

   **Solid fill is the most secure default.** Pixelation and blur can theoretically be reversed with enough effort, especially at low intensity. For truly sensitive data (SSNs, passwords, medical records), always use solid fill.

4. **Apply the redaction.** Examples for each method:

   **Solid fill** (recommended for sensitive data):
   ```
   drawRect({ resourceId, x: 100, y: 200, width: 300, height: 50,
              fillColor: "#000000" })
   ```

   **Pixelate** (for faces, casual redaction):
   ```
   pixelateRegion({ resourceId, x: 100, y: 200, w: 300, h: 50,
                    blockSize: 20 })
   ```

   **Blur** (for background details, soft redaction):
   ```
   blurRegion({ resourceId, x: 100, y: 200, w: 300, h: 50,
                strength: 90 })
   ```

   For multiple regions, call the chosen tool once per region. Each call modifies the image in-place.

5. **Save.** Call `@rightplace/image-editor.saveImage` with `{ resourceId }`. Use `saveAs` with a `_redacted` suffix to preserve the unredacted original.

6. **Announce.** Call `@rightplace/image-editor.announceContentChanged` with `{ resourceId }` to refresh other viewers.

## Constraints

- Redaction is destructive — the covered pixels are permanently lost once saved. Always confirm regions with the user before applying, and prefer `saveAs` to keep the original.
- For pixelation, `blockSize` below 10 leaves enough detail for OCR or face recognition to succeed; use 15-25 for text redaction, 20-30 for faces.
- For blur, `strength` below 60 may still leave readable text outlines; use 80-100 for meaningful obscuration.
- Solid fill with `#000000` (black) is the universal standard for redaction. Use `#808080` (grey) or `#FFFFFF` (white) if black boxes clash with the image's visual tone.
- This skill does not detect sensitive content automatically — the user must identify regions. If the user is unsure of coordinates, open the image in the editor panel and use the selection tool to measure.
- Image metadata (EXIF, XMP) may contain sensitive data (GPS location, camera serial) that this skill does not strip. Warn the user if they are redacting for privacy; metadata removal requires a separate export step.
- **Use ONLY `@rightplace/image-editor.*` tools.** Do NOT use built-in code execution (Python, Node, shell scripts), image generation (DALL-E, etc.), or any other tool outside the image editor applet. Every step must go through `rprp call @rightplace/image-editor.<method>`.
