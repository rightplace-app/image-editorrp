import { describe, expect, it, vi } from "vitest";
import { readSiteImage, siteImageOf } from "../../adapter/siteImage";

const file = { resourceId: "R1", sourceUrl: "http://shop.local/a.png", name: "a.png" };

describe("an image opened from a site's media library", () => {
  it("is taken from a whole hand-over only", () => {
    expect(siteImageOf({ wpOrigin: { ...file, attachmentId: 7 } })).toEqual({ ...file, attachmentId: 7 });
    for (const seed of [null, {}, { filePath: "/tmp/a.png" }, { wpOrigin: { resourceId: "R1", attachmentId: 7 } }, { wpOrigin: { ...file, attachmentId: "7" } }]) {
      expect(siteImageOf(seed)).toBeNull();
    }
  });

  it("is read through the site's Applet to its end", async () => {
    const read = vi.fn(async ({ offset }: { offset: number }) => (offset === 0 ? { base64: "QUJD", nextOffset: 3, done: false } : { base64: "REU=", nextOffset: 5, done: true }));
    const ctx = { uuid: () => "op", methods: { "@rightplace/image-editor.readSiteImage": read } } as never;
    await expect(readSiteImage(ctx, file)).resolves.toBe("QUJDREU=");
    expect(read.mock.calls.map(([a]) => a)).toEqual([0, 3].map((offset) => ({ hostUuid: "R1", sourceUrl: file.sourceUrl, name: file.name, operationId: "op", offset })));
    await expect(readSiteImage({ uuid: () => "op", methods: { "@rightplace/image-editor.readSiteImage": async () => ({ base64: "", nextOffset: 0, done: false }) } } as never, file)).rejects.toThrow("could not be read");
  });
});
