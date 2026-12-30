import { describe, expect, it } from "vitest";

import { canSaveOver, folderImageOf } from "../../adapter/folderImage.js";

const holder = { appletId: "@rightplace/local-folder" };
const image = { resourceId: "f1", folder: "/work", path: "/work/a.png", name: "a.png" };

describe("an image handed over by a Local Folder", () => {
  it("takes a whole one and refuses a part of one", () => {
    expect(folderImageOf({ file: { ...holder, ...image, extra: 1 } })).toEqual(image);
    expect(folderImageOf({ file: { ...holder, ...image, folder: "" } })).toBeNull();
    expect(folderImageOf({ file: { ...holder, ...image, path: "/work/run.sh", name: "a.png" } })?.name).toBe("run.sh");
    expect(folderImageOf({ filePath: "/work/a.png" })).toBeNull();
    expect(folderImageOf({ file: { ...image, appletId: "@acme/files" } })).toBeNull();
    expect(folderImageOf(null)).toBeNull();
  });

  it("saves over the kinds of file the editor writes only", () => {
    expect(["a.PNG", "a.jpg", "a.jpeg", "a.webp"].every(canSaveOver)).toBe(true);
    expect(["a.gif", "a.svg", "a.bmp", "a.avif", "png"].some(canSaveOver)).toBe(false);
  });
});
