import { describe, expect, it } from "vitest";

import { buildImageSaveRequest } from "../imageSave.js";

describe("buildImageSaveRequest", () => {
  it("uses the Windows parent directory as the filesystem security base", () => {
    expect(
      buildImageSaveRequest("C:\\Users\\askry\\Pictures\\edited.jpg", [1, 2, 3]),
    ).toEqual({
      path: "C:\\Users\\askry\\Pictures\\edited.jpg",
      basePath: "C:\\Users\\askry\\Pictures",
      data: [1, 2, 3],
    });
  });

  it("uses the POSIX parent directory as the filesystem security base", () => {
    expect(buildImageSaveRequest("/Users/ryan/Pictures/edited.jpg", [4, 5])).toEqual({
      path: "/Users/ryan/Pictures/edited.jpg",
      basePath: "/Users/ryan/Pictures",
      data: [4, 5],
    });
  });
});
