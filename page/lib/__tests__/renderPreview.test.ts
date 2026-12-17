import { describe, expect, it } from "vitest";

import { shouldUseDownscaledPreview } from "../renderPreview.js";

describe("shouldUseDownscaledPreview", () => {
  it("does not use the stale base preview while a layer effect is active", () => {
    expect(
      shouldUseDownscaledPreview({
        hasPreview: true,
        hasLayerEffect: true,
        scaledImageWidth: 1_200,
        viewportWidth: 1_000,
      }),
    ).toBe(false);
  });

  it("uses the downscaled preview when no layer effect is active", () => {
    expect(
      shouldUseDownscaledPreview({
        hasPreview: true,
        hasLayerEffect: false,
        scaledImageWidth: 1_200,
        viewportWidth: 1_000,
      }),
    ).toBe(true);
  });

  it("uses the full composite when zoomed beyond the preview threshold", () => {
    expect(
      shouldUseDownscaledPreview({
        hasPreview: true,
        hasLayerEffect: false,
        scaledImageWidth: 2_000,
        viewportWidth: 1_000,
      }),
    ).toBe(false);
  });
});
