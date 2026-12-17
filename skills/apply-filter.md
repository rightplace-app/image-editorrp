# Apply a Filter

Apply a colour / tone adjustment (brightness, contrast, saturation, levels, curves, hue rotation, blur, sharpen) to an image and persist the filtered bytes.

## When to use this skill

- The user asks "make this brighter" / "boost contrast" / "desaturate" / "blur the background".
- A workflow needs a normalised exposure before downstream model inputs.
- The user is iterating on a screenshot and wants quick tonal cleanup.

## Steps

1. **Open the image.** Call `@rightplace/image-editor.openImage` with `{ resourceId }`. The panel renders the bytes into the editor canvas.

2. **Pick the filter parameters.** Common adjustments:

   | Filter | Parameter | Default | Range |
   |---|---|---|---|
   | Brightness | `brightness` | 0 | -100 .. +100 |
   | Contrast | `contrast` | 0 | -100 .. +100 |
   | Saturation | `saturation` | 0 | -100 .. +100 |
   | Hue rotate | `hue` | 0 | 0 .. 360 |
   | Gaussian blur | `blurRadius` | 0 | 0 .. 50 px |
   | Sharpen | `sharpen` | 0 | 0 .. 100 |
   | Levels | `{ blackPoint, whitePoint, gamma }` | 0/255/1 | 0..255, 0..255, 0.1..3 |
   | Curves | piecewise control points | identity | 0..255 → 0..255 |

   Confirm parameter values with the user — small numbers go a long way.

3. **Apply (panel-side).** The applet's `imageFilters` module runs the per-pixel kernel inside the rendered editor.

4. **Save.** Call `@rightplace/image-editor.saveImage` with `{ resourceId }` (or pass `{ saveAs }` for a "_filtered" variant on non-trivial adjustments).

5. **Announce.** Call `@rightplace/image-editor.announceContentChanged` with `{ resourceId }` to refresh other viewers.

## Constraints

- Don't stack more than 3 filters in one pass without an interim preview — easy to over-process.
- Filters are non-destructive in `.rpimg` (stored as adjustment layers); they bake into the pixels for PNG / JPG / WEBP.
- Hue rotation on greyscale images has no visible effect; warn the user before applying.
- Curves with very steep slopes can cause posterisation (banding); reduce the slope or apply with a smaller delta.
- **Use ONLY `@rightplace/image-editor.*` tools.** Do NOT use built-in code execution (Python, Node, shell scripts), image generation (DALL-E, etc.), or any other tool outside the image editor applet. Every step must go through `rprp call @rightplace/image-editor.<method>`.
