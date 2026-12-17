import { describe, expect, it } from "vitest";

import { getOverlayCloseRequestId } from "../contentOverlayClose.js";

describe("getOverlayCloseRequestId", () => {
  it("accepts a close request for the mounted editor instance", () => {
    expect(
      getOverlayCloseRequestId(
        { id: "overlay-1", resourceId: "tool:@rightplace/image-editor:session-1" },
        "tool:@rightplace/image-editor:session-1",
      ),
    ).toBe("overlay-1");
  });

  it("ignores close requests sent to another editor instance", () => {
    expect(
      getOverlayCloseRequestId(
        { id: "overlay-2", resourceId: "tool:@rightplace/image-editor:session-2" },
        "tool:@rightplace/image-editor:session-1",
      ),
    ).toBeNull();
  });
});
