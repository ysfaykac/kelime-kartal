import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyFile, ProgressFile } from "./logic";
import { pull, pushMerged, SyncConfig, SyncError } from "./sync";

const cfg: SyncConfig = { repo: "owner/repo", path: "progress.json", token: "test-token" };
const URL_ = "https://api.github.com/repos/owner/repo/contents/progress.json";
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => {
    throw new Error("unexpected fetch call");
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

// GitHub returns base64 wrapped every 60 characters.
const wrap = (b64: string) => b64.replace(/(.{60})/g, "$1\n");
const encode = (file: unknown) => wrap(btoa(JSON.stringify(file)));
const got = (file: unknown, sha: string) =>
  new Response(JSON.stringify({ content: encode(file), sha }), { status: 200 });
const status = (n: number) => new Response("{}", { status: n });
const sentBody = (i: number) => JSON.parse(fetchMock.mock.calls[i][1].body);
const sentFile = (i: number) => JSON.parse(atob(sentBody(i).content));
const st = (s: number, at: number) => ({ s, t: 0, w: false, m: 0, at });

async function caught(p: Promise<unknown>): Promise<any> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected a rejection");
}

describe("pull", () => {
  it("returns an empty file and no sha on 404", async () => {
    fetchMock.mockResolvedValueOnce(status(404));
    expect(await pull(cfg)).toEqual({ file: emptyFile(), sha: null });
  });

  it("decodes GitHub's line-wrapped base64 and returns the sha", async () => {
    const words: ProgressFile["words"] = {};
    for (let i = 1; i <= 10; i++) words[i] = st(i % 4, 1000 + i);
    const file: ProgressFile = { v: 1, resetAt: 0, words };
    expect(encode(file).includes("\n")).toBe(true);
    fetchMock.mockResolvedValueOnce(got(file, "sha1"));
    expect(await pull(cfg)).toEqual({ file, sha: "sha1" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(URL_);
    expect(init.headers.Authorization).toBe("Bearer test-token");
    expect(init.cache).toBe("no-store");
  });

  it("fills missing fields of a partial remote file", async () => {
    const words = { 1: st(1, 5) };
    fetchMock.mockResolvedValueOnce(got({ words }, "sha1"));
    const { file } = await pull(cfg);
    expect(file.resetAt).toBe(0);
    expect(file.v).toBe(1);
    expect(file.words).toEqual(words);
  });

  it.each([401, 500])("throws SyncError with the status on %i", async (code) => {
    fetchMock.mockResolvedValueOnce(status(code));
    const e = await caught(pull(cfg));
    expect(e).toBeInstanceOf(SyncError);
    expect(e).toMatchObject({ status: code });
  });

  // Current behavior; F-004 may wrap this in SyncError — update this test then.
  it("lets a bad-JSON payload escape as SyntaxError, not SyncError", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ content: btoa("not json"), sha: "x" }), { status: 200 }),
    );
    const e = await caught(pull(cfg));
    expect(e).toBeInstanceOf(SyntaxError);
    expect(e).not.toBeInstanceOf(SyncError);
  });

  // Current behavior; F-004 may wrap this in SyncError — update this test then.
  it("lets invalid base64 escape as a non-SyncError", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ content: "not base64!!", sha: "x" }), { status: 200 }),
    );
    const e = await caught(pull(cfg));
    expect(e).not.toBeInstanceOf(SyncError);
    expect(e.name).toBe("InvalidCharacterError");
  });
});
