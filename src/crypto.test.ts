import { describe, expect, it } from "vitest";
import { importRawKey, open, openWithKey, seal } from "./crypto";

describe("crypto", () => {
  it("round-trips with the right password and remembers the key", async () => {
    const sealed = await seal('{"ok":"çğış"}', "correct horse");
    const { text, rawKey } = await open(sealed, "correct horse");
    expect(text).toBe('{"ok":"çğış"}');
    expect(await openWithKey(sealed, await importRawKey(rawKey))).toBe(text);
  });

  it("rejects a wrong password", async () => {
    const sealed = await seal("secret", "correct horse");
    await expect(open(sealed, "wrong horse")).rejects.toThrow();
  });
});
