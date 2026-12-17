# Add a Watermark

Overlay a semi-transparent watermark onto an image for copyright protection or branding.

## When to use this skill

- The user asks "add a watermark" / "stamp this image" / "mark this as draft" / "protect this image".
- A workflow needs copyright branding before publishing to WordPress or delivering to a client.
- The user wants a repeating diagonal pattern or text overlay to discourage unauthorised reuse.

## Critical rule — only draw what the user asked for

The watermark content MUST be exactly what the user specifies. If the user says "RightPlace", the watermark is the text "RightPlace". Do NOT add decorative shapes (stars, ellipses, logos, icons) unless the user explicitly asks for them.

## Available tools

| Tool | Purpose |
|---|---|
| `drawText` | Render the user's text onto the image (font, size, colour, position, opacity). **This is the primary tool for text watermarks.** |
| `drawRect` | Semi-transparent background band behind text for readability on busy images. |
| `drawPath` | Diagonal line patterns (batch many `moveTo`/`lineTo` segments in one call). |
| `drawLine` | Single accent lines. For repeating patterns, prefer `drawPath` to avoid multiple read-write cycles. |

## Steps

1. **Open the image.** Call `@rightplace/image-editor.openImage` with `{ resourceId }`. Note the `width` and `height` from the response.

2. **Ask the user** for:
   - **Text**: the exact string to render (e.g. "RightPlace", "DRAFT", "CONFIDENTIAL").
   - **Style**: text-only centre overlay, diagonal line pattern, or both. Default to text centre overlay if not specified.
   - **Opacity**: subtle (25%), medium (40%), strong (60%). Default to medium if not specified.

3. **Draw the watermark.**

   Use `#RRGGBBAA` hex colours for transparency:
   - `40` (25% opacity) — subtle.
   - `66` (40% opacity) — balanced.
   - `99` (60% opacity) — strong.

   **Text overlay** (primary watermark method):
   ```
   // Optional: background band for readability
   drawRect({ resourceId,
              x: width*0.1, y: height*0.45,
              width: width*0.8, height: height*0.1,
              cornerRadius: 16, fillColor: "#00000040" })

   // Text watermark
   drawText({ resourceId,
              text: "RightPlace",
              x: width/2, y: height/2,
              fontSize: min(width, height) * 0.06,
              color: "#FFFFFF66",
              alignment: "center" })
   ```

   **Diagonal line pattern** (use a SINGLE `drawPath` call):

   Each drawing tool call reads the full image, draws, and writes it back.
   Batch all line segments into one `drawPath` to avoid N round-trips:
   ```
   spacing = 400    // 300-500 for large images (4000px+), 120-200 for small
   commands = []
   for offset in range(-height, width + height, spacing):
       x1, y1 = offset, 0
       x2, y2 = offset + height, height
       // CRITICAL: clamp to image bounds (0..width-1, 0..height-1)
       if x1 < 0: y1 = -x1; x1 = 0
       if x2 > width-1: y2 -= (x2 - width + 1); x2 = width-1
       if y1 >= height or y2 <= 0 or x1 >= width: skip
       commands.push({ type: "moveTo", x: x1, y: y1 })
       commands.push({ type: "lineTo", x: x2, y: y2 })

   drawPath({ resourceId, commands, strokeColor: "#FFFFFF30", strokeWidth: 2 })
   ```

   **Combined** (diagonal lines + centred text): draw the line pattern first, then the text on top.

4. **Save.** Call `@rightplace/image-editor.saveImage` with `{ resourceId }`. Use `saveAs` with a `_watermarked` suffix if the user wants to keep the clean original.

5. **Announce.** Call `@rightplace/image-editor.announceContentChanged` with `{ resourceId }` to refresh other viewers.

## Constraints

- **Only render what the user specified.** No stars, logos, icons, or decorative shapes unless explicitly requested.
- **Use `drawText` for text watermarks.** Do NOT approximate text with `drawPath` stroke hacks.
- **Batch drawing calls.** Each tool call reads + writes the full image. For repeating line patterns, use a single `drawPath` with all `moveTo`/`lineTo` segments. One call vs. 30+ calls is the difference between seconds and minutes.
- **Clamp coordinates.** All x/y values must stay within `0..width-1` and `0..height-1`. Out-of-bounds coordinates cause a panic.
- Watermark shapes are rasterised directly onto the image pixels — this is destructive. Prefer `saveAs` with a `_watermarked` suffix.
- Alpha values below `20` (~12% opacity) are nearly invisible; recommend `40`+ for meaningful coverage.
- For diagonal patterns on large images (4000px+), use `spacing` of 300-500px. For smaller images (<2000px), 120-200px.
- **Use ONLY `@rightplace/image-editor.*` tools.** Do NOT use built-in code execution (Python, Node, shell scripts), image generation (DALL-E, etc.), or any other tool outside the image editor applet. Every step must go through `rprp call @rightplace/image-editor.<method>`.
