# Create a Blog Thumbnail

Turn any photo into a polished blog or social thumbnail with proper dimensions, mood adjustments, and text overlay.

## When to use this skill

- The user asks "make a blog thumbnail", "create a thumbnail for my post", "turn this into a cover image".
- The user provides a title, topic, or blog post name and wants a social/blog-ready image.
- A workflow needs a consistently sized hero image with text overlay.

## Standard thumbnail sizes

| Platform | Dimensions | Aspect ratio |
|---|---|---|
| Blog / Open Graph | 1200 x 630 | 1.91:1 |
| Twitter / X card | 1200 x 628 | ~1.91:1 |
| YouTube thumbnail | 1280 x 720 | 16:9 |
| LinkedIn post | 1200 x 627 | 1.91:1 |

Default to **1200 x 630** (Open Graph) unless the user specifies a platform.

## Steps

1. **Read the current image dimensions.** Call any transform tool (e.g. `@rightplace/image-editor.crop`) — the response includes `width` and `height`. Or use the image metadata from the resource's `configJson`.

2. **Crop to target aspect ratio.** Calculate the largest centred rectangle at 1.91:1 that fits inside the source image:

   ```
   targetRatio = 1200 / 630   // 1.904

   if sourceWidth / sourceHeight > targetRatio:
       cropHeight = sourceHeight
       cropWidth  = round(sourceHeight * targetRatio)
       x = round((sourceWidth - cropWidth) / 2)
       y = 0
   else:
       cropWidth  = sourceWidth
       cropHeight = round(sourceWidth / targetRatio)
       x = 0
       y = round((sourceHeight - cropHeight) / 2)

   crop({ resourceId, x, y, width: cropWidth, height: cropHeight })
   ```

3. **Resize to final dimensions.**

   ```
   resize({ resourceId, width: 1200, height: 630, maintainAspectRatio: false })
   ```

4. **Set the mood.** Apply subtle adjustments to make the image feel more cinematic:

   ```
   adjustContrast({ resourceId, amount: 15 })
   vignette({ resourceId, amount: 35 })
   ```

5. **Build the text area.** Layer multiple thin semi-transparent rectangles to simulate a smooth gradient fade from transparent to dark at the bottom. Each strip overlaps and adds opacity gradually — no hard edges:

   ```
   // 6-strip gradient: top strip is barely visible, bottom strip is darkest.
   // Each strip is 60px tall, stacked with 10px overlap for seamless blending.

   drawRect({ resourceId, x: 0, y: 330, width: 1200, height: 60, fillColor: "#00000008" })
   drawRect({ resourceId, x: 0, y: 370, width: 1200, height: 60, fillColor: "#00000015" })
   drawRect({ resourceId, x: 0, y: 410, width: 1200, height: 60, fillColor: "#00000025" })
   drawRect({ resourceId, x: 0, y: 440, width: 1200, height: 60, fillColor: "#00000035" })
   drawRect({ resourceId, x: 0, y: 470, width: 1200, height: 80, fillColor: "#00000045" })
   drawRect({ resourceId, x: 0, y: 530, width: 1200, height: 100, fillColor: "#00000050" })
   ```

6. **Add title.** Place the blog title centred in the dark area:

   ```
   drawText({ resourceId,
              text: "Your Blog Title Here",
              x: 600, y: 510,
              fontSize: 44,
              color: "#FFFFFF",
              alignment: "center" })
   ```

7. **Add a thin separator line** between title and author:

   ```
   drawLine({ resourceId,
              x1: 500, y1: 545,
              x2: 700, y2: 545,
              color: "#FFFFFF50",
              thickness: 1 })
   ```

8. **Add author name** (if provided):

   ```
   drawText({ resourceId,
              text: "Author Name",
              x: 600, y: 585,
              fontSize: 20,
              color: "#FFFFFFAA",
              alignment: "center" })
   ```

9. **Save.** Call `@rightplace/image-editor.saveImage` with `{ resourceId }`.

## Constraints

- **Crop before resize.** Always crop to the correct aspect ratio first, then resize. Resizing a non-matching ratio distorts the image.
- **Clamp coordinates.** After resize the canvas is exactly 1200x630. All x/y values must stay within these bounds.
- **Title length.** If the title exceeds ~35 characters, reduce `fontSize` to 36. Over ~50 characters, reduce to 28.
- **Font size is in pixels**, not points. 44px at 1200px width fits roughly 22 characters.
- **Only draw what the user asked for.** Do not add decorative shapes, logos, or borders unless explicitly requested.
- Each tool call reads + writes the full image. Plan all operations before executing.
- **Use ONLY `@rightplace/image-editor.*` tools.** Do NOT use built-in code execution (Python, Node, shell scripts), image generation (DALL-E, etc.), or any other tool outside the image editor applet. Every step must go through `rprp call @rightplace/image-editor.<method>`.
