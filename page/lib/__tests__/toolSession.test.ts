import { describe, expect, it } from "vitest";
import { persistImageSource } from "../imageSourcePersistence";
import { pictureOf, projectName, sessionOfPicture, takePicture, workKey } from "../toolSession";

const TOOL = "tool:@rightplace/image-editor:s1";

describe("a picture of the tool that becomes a Resource", () => {
  it("is named by the copy the tool keeps", () => {
    expect(pictureOf(sessionOfPicture(workKey(TOOL)))).toBe(`${TOOL}:work`);
    for (const other of [null, {}, { filePath: "/a.png" }, { picture: { copy: "r1" } }, { picture: { copy: 7 } }]) expect(pictureOf(other)).toBeNull();
  });

  it("is read back from that copy, with its layers after a change", async () => {
    const rows = new Map<string, string>();
    const ctx = { sdk: { appletState: {
      get: async ({ scopeKey }: { scopeKey: string }) => rows.get(scopeKey) ?? null,
      set: async ({ scopeKey, valueJson }: { scopeKey: string; valueJson: string }) => { rows.set(scopeKey, valueJson); },
    } } } as never;
    await persistImageSource(ctx, workKey(TOOL), { name: projectName("cat.big.png"), kind: "rpimg", dataBase64: "QUJD" });
    await expect(takePicture(ctx, workKey(TOOL))).resolves.toEqual({ name: "cat.big.rpimg", kind: "rpimg", dataBase64: "QUJD" });
    await expect(takePicture(ctx, TOOL)).rejects.toThrow("no longer available");
  });
});
