import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyFile, ProgressFile } from "./logic";
import { classifySyncError, pull, pushMerged, retryDelay, SyncConfig, SyncError } from "./sync";

const cfg: SyncConfig = { repo: "owner/repo", path: "progress.json", token: "test-token" };
const URL_ = "https://api.github.com/repos/owner/repo/contents/progress.json";
let fetchMock: ReturnType<typeof vi.fn>;
const waits: number[] = [];
const noWait = async (ms: number) => {
  waits.push(ms);
};

beforeEach(() => {
  waits.length = 0;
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

  const corrupt = { status: 0, kind: "corrupt" };

  it("wraps a bad-JSON payload in SyncError (corrupt)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ content: btoa("not json"), sha: "x" }), { status: 200 }),
    );
    const e = await caught(pull(cfg));
    expect(e).toBeInstanceOf(SyncError);
    expect(e).toMatchObject(corrupt);
  });

  it("wraps invalid base64 in SyncError (corrupt)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ content: "not base64!!", sha: "x" }), { status: 200 }),
    );
    const e = await caught(pull(cfg));
    expect(e).toBeInstanceOf(SyncError);
    expect(e).toMatchObject(corrupt);
  });

  it("wraps a non-JSON 200 body in SyncError (corrupt)", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
    const e = await caught(pull(cfg));
    expect(e).toBeInstanceOf(SyncError);
    expect(e).toMatchObject(corrupt);
  });

  it.each(["null", "5", '"x"'])("rejects non-object content %s as corrupt", async (v) => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ content: btoa(v), sha: "x" }), { status: 200 }),
    );
    const e = await caught(pull(cfg));
    expect(e).toBeInstanceOf(SyncError);
    expect(e).toMatchObject(corrupt);
  });

  it("rejects a words field that is not an object as corrupt", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ content: btoa(JSON.stringify({ words: "x" })), sha: "x" }), {
        status: 200,
      }),
    );
    const e = await caught(pull(cfg));
    expect(e).toBeInstanceOf(SyncError);
    expect(e).toMatchObject(corrupt);
  });

  const limited = (code: number, headers: Record<string, string>) =>
    new Response("{}", { status: code, headers });

  it("marks a 403 with x-ratelimit-remaining 0 as limit", async () => {
    fetchMock.mockResolvedValueOnce(limited(403, { "x-ratelimit-remaining": "0" }));
    expect(await caught(pull(cfg))).toMatchObject({ status: 403, kind: "limit" });
  });

  it("marks a 403 with retry-after as limit", async () => {
    fetchMock.mockResolvedValueOnce(limited(403, { "retry-after": "60" }));
    expect(await caught(pull(cfg))).toMatchObject({ status: 403, kind: "limit" });
  });

  it("marks a 429 as limit", async () => {
    fetchMock.mockResolvedValueOnce(status(429));
    expect(await caught(pull(cfg))).toMatchObject({ status: 429, kind: "limit" });
  });

  it("keeps a plain 403 as http", async () => {
    fetchMock.mockResolvedValueOnce(status(403));
    expect(await caught(pull(cfg))).toMatchObject({ status: 403, kind: "http" });
  });
});

describe("pushMerged", () => {
  const local: ProgressFile = { v: 1, resetAt: 0, words: { 1: st(2, 200), 2: st(1, 50) } };
  const remote: ProgressFile = { v: 1, resetAt: 0, words: { 1: st(1, 100) } };

  it("merges with the remote copy and PUTs it with the remote sha", async () => {
    fetchMock.mockResolvedValueOnce(got(remote, "sha1")).mockResolvedValueOnce(status(200));
    const res = await pushMerged(cfg, local);
    expect(res).toEqual({ v: 1, resetAt: 0, words: { 1: st(2, 200), 2: st(1, 50) } });
    expect(fetchMock.mock.calls.length).toBe(2);
    const init = fetchMock.mock.calls[1][1];
    expect(init.method).toBe("PUT");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(init.headers.Authorization).toBe("Bearer test-token");
    expect(sentBody(1).sha).toBe("sha1");
    expect(sentFile(1)).toEqual(res);
  });

  it("creates the file without a sha when the remote is missing", async () => {
    fetchMock.mockResolvedValueOnce(status(404)).mockResolvedValueOnce(status(201));
    await pushMerged(cfg, local);
    expect("sha" in sentBody(1)).toBe(false);
    expect(sentFile(1)).toEqual(local);
    expect(fetchMock.mock.calls.length).toBe(2);
  });

  it.each([409, 422])("retries after a %i conflict with the fresh sha", async (code) => {
    const remote2: ProgressFile = { v: 1, resetAt: 0, words: { 1: st(1, 100), 3: st(3, 300) } };
    fetchMock
      .mockResolvedValueOnce(got(remote, "sha1"))
      .mockResolvedValueOnce(status(code))
      .mockResolvedValueOnce(got(remote2, "sha2"))
      .mockResolvedValueOnce(status(200));
    const res = await pushMerged(cfg, local, noWait);
    expect(fetchMock.mock.calls.length).toBe(4);
    expect(waits.length).toBe(1);
    for (const w of waits) {
      expect(w).toBeGreaterThanOrEqual(250);
      expect(w).toBeLessThan(750);
    }
    expect(sentBody(3).sha).toBe("sha2");
    const expected = { v: 1, resetAt: 0, words: { 1: st(2, 200), 2: st(1, 50), 3: st(3, 300) } };
    expect(res).toEqual(expected);
    expect(sentFile(3)).toEqual(expected);
  });

  it("gives up after three conflicts with SyncError status 0", async () => {
    for (let n = 1; n <= 3; n++) {
      fetchMock.mockResolvedValueOnce(got(remote, `sha${n}`)).mockResolvedValueOnce(status(409));
    }
    const e = await caught(pushMerged(cfg, local, noWait));
    expect(e).toBeInstanceOf(SyncError);
    expect(e.message).toBe("GitHub conflict");
    expect(e.status).toBe(0);
    expect(fetchMock.mock.calls.length).toBe(6);
    expect(waits.length).toBe(2);
    for (const w of waits) {
      expect(w).toBeGreaterThanOrEqual(250);
      expect(w).toBeLessThan(750);
    }
  });

  it("does not retry a 401 on PUT", async () => {
    fetchMock.mockResolvedValueOnce(got(remote, "sha1")).mockResolvedValueOnce(status(401));
    const e = await caught(pushMerged(cfg, local));
    expect(e).toBeInstanceOf(SyncError);
    expect(e.status).toBe(401);
    expect(fetchMock.mock.calls.length).toBe(2);
  });

  it("does not wait on a non-conflict error", async () => {
    fetchMock.mockResolvedValueOnce(got(remote, "sha1")).mockResolvedValueOnce(status(401));
    await expect(pushMerged(cfg, local, noWait)).rejects.toBeInstanceOf(SyncError);
    expect(waits.length).toBe(0);
  });

  it("does not retry when the GET fails, even with 409", async () => {
    fetchMock.mockResolvedValueOnce(status(409));
    const e = await caught(pushMerged(cfg, local));
    expect(e).toBeInstanceOf(SyncError);
    expect(e.status).toBe(409);
    expect(fetchMock.mock.calls.length).toBe(1);
  });

  it("lets a network error through without retrying", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const e = await caught(pushMerged(cfg, local));
    expect(e).toBeInstanceOf(TypeError);
    expect(fetchMock.mock.calls.length).toBe(1);
  });

  it("marks a rate-limited 403 on PUT as limit", async () => {
    fetchMock
      .mockResolvedValueOnce(got(remote, "sha1"))
      .mockResolvedValueOnce(
        new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } }),
      );
    const e = await caught(pushMerged(cfg, local));
    expect(e).toMatchObject({ status: 403, kind: "limit" });
    expect(fetchMock.mock.calls.length).toBe(2);
  });
});

describe("classifySyncError", () => {
  it.each([
    ["TypeError", new TypeError("fetch failed"), "retry"],
    ["plain Error", new Error("boom"), "retry"],
    ["500", new SyncError("GitHub 500", 500), "retry"],
    ["502", new SyncError("GitHub 502", 502), "retry"],
    ["503", new SyncError("GitHub 503", 503), "retry"],
    ["408", new SyncError("GitHub 408", 408), "retry"],
    ["429 limit", new SyncError("GitHub 429", 429, "limit"), "retry"],
    ["403 limit", new SyncError("GitHub 403", 403, "limit"), "retry"],
    ["conflict", new SyncError("GitHub conflict", 0, "conflict"), "retry"],
    ["401", new SyncError("GitHub 401", 401), "auth"],
    ["403", new SyncError("GitHub 403", 403), "auth"],
    ["404", new SyncError("GitHub 404", 404), "auth"],
    ["corrupt", new SyncError("Bad progress file", 0, "corrupt"), "corrupt"],
    ["400", new SyncError("GitHub 400", 400), "other"],
    ["409 on GET", new SyncError("GitHub 409", 409), "other"],
  ])("%s -> %s", (_name, err, expected) => {
    expect(classifySyncError(err)).toBe(expected);
  });
});

describe("retryDelay", () => {
  it("backs off 5, 15, 60 seconds then stops", () => {
    expect(retryDelay(0)).toBe(5000);
    expect(retryDelay(1)).toBe(15000);
    expect(retryDelay(2)).toBe(60000);
    expect(retryDelay(3)).toBeNull();
    expect(retryDelay(10)).toBeNull();
  });
});
