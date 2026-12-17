export const CONTENT_OVERLAY_CLOSE_REQUEST_EVENT =
  "applet:content-overlay-close-request";
export const CONTENT_OVERLAY_CLOSE_CONFIRMED_EVENT =
  "applet:content-overlay-close-confirmed";

interface ContentOverlayCloseRequest {
  id?: unknown;
  resourceId?: unknown;
}

export function getOverlayCloseRequestId(
  payload: unknown,
  mountedResourceId: string,
): string | null {
  if (!payload || typeof payload !== "object") return null;
  const request = payload as ContentOverlayCloseRequest;
  if (
    typeof request.id !== "string" ||
    request.id.length === 0 ||
    request.resourceId !== mountedResourceId
  ) {
    return null;
  }
  return request.id;
}
