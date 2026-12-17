import { describe, expect, it } from "vitest";
import { pathBasename, pathDirname, pathJoin } from "../path-utils.js";

describe("image editor filesystem path helpers", () => {
  it("handles Windows paths when deriving an export parent", () => {
    const file = String.raw`C:\Users\Ryan\Pictures\edited.webp`;
    expect(pathDirname(file)).toBe(String.raw`C:\Users\Ryan\Pictures`);
    expect(pathBasename(file)).toBe("edited.webp");
    expect(pathJoin(pathDirname(file), ".originals")).toBe(String.raw`C:\Users\Ryan\Pictures\.originals`);
  });

  it("keeps POSIX paths portable", () => {
    expect(pathDirname("/tmp/edited.webp")).toBe("/tmp");
    expect(pathJoin("/tmp", ".originals")).toBe("/tmp/.originals");
  });
});
