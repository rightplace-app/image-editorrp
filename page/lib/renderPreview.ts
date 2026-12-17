export interface DownscaledPreviewOptions {
  hasPreview: boolean;
  hasLayerEffect: boolean;
  scaledImageWidth: number;
  viewportWidth: number;
}

/**
 * The downscaled preview contains the unfiltered layer composite. Keep it out
 * of the render path while an adjustment is active so the filtered composite
 * remains visible during live editing.
 */
export function shouldUseDownscaledPreview({
  hasPreview,
  hasLayerEffect,
  scaledImageWidth,
  viewportWidth,
}: DownscaledPreviewOptions): boolean {
  return hasPreview && !hasLayerEffect && scaledImageWidth < viewportWidth * 2;
}
