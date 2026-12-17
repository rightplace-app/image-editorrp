import { describe, expect, it, vi } from "vitest";

import {
  describeImageLoadFailure,
  loadImageViaBase64,
} from "../imageLoad.js";

describe("loadImageViaBase64", () => {
  it("uses an OS-aware parent path for Windows staged files", async () => {
    const openImage = vi.fn(async () => "aW1hZ2U=");
    const loadDataUrl = vi.fn(async () => undefined);

    await loadImageViaBase64({
      filePath: "C:\\Users\\Ryan\\AppData\\Local\\Temp\\rightplace-wp-drag\\photo.png",
      openImage,
      loadDataUrl,
    });

    expect(openImage).toHaveBeenCalledWith({
      path: "C:\\Users\\Ryan\\AppData\\Local\\Temp\\rightplace-wp-drag\\photo.png",
      basePath: "C:\\Users\\Ryan\\AppData\\Local\\Temp\\rightplace-wp-drag",
    });
    expect(loadDataUrl).toHaveBeenCalledWith("data:image/png;base64,aW1hZ2U=");
  });

  it("identifies file-read failures", async () => {
    const openImage = vi.fn(async () => {
      throw new Error("Cannot resolve base path: path not found");
    });

    await expect(
      loadImageViaBase64({
        filePath: "/tmp/rightplace-wp-drag/photo.jpg",
        openImage,
        loadDataUrl: vi.fn(),
      }),
    ).rejects.toMatchObject({ stage: "read" });
  });
});

describe("describeImageLoadFailure", () => {
  it("preserves the technical reason and provides a read-stage hint", () => {
    const details = describeImageLoadFailure(
      Object.assign(new Error("Cannot resolve target path: No such file"), {
        stage: "read",
      }),
      "/tmp/rightplace-wp-drag/photo.jpg",
    );

    expect(details.title).toBe("Couldn’t load photo.jpg");
    expect(details.message).toMatch(/temporary image file/i);
    expect(details.hint).toMatch(/no longer exists/i);
    expect(details.technicalDetails).toContain("No such file");
  });

  it("explains likely decode failures", () => {
    const details = describeImageLoadFailure(
      Object.assign(new Error("Image element could not decode the data"), {
        stage: "decode",
      }),
      "/tmp/photo.avif",
    );

    expect(details.message).toMatch(/could not decode/i);
    expect(details.hint).toMatch(/corrupt|format|image data/i);
  });
});

describe("images outside the Resource's folder", () => {
  it("treats only absolute paths as outside", async () => {
    const { isOutsideFolder, describeOutsideFolder } = await import("../imageLoad.js");
    expect(isOutsideFolder("/Users/a/b.png")).toBe(true);
    expect(isOutsideFolder("C:\\a\\b.png")).toBe(true);
    expect(isOutsideFolder("\\\\server\\b.png")).toBe(true);
    expect(isOutsideFolder("b.png")).toBe(false);
    expect(isOutsideFolder("sub/b.png")).toBe(false);
    const details = describeOutsideFolder("/Users/a/b.png");
    expect(details.stage).toBe("outside");
    expect(details.title).toBe("Bring b.png in");
  });
});
