// Progress sync through a private GitHub repo (contents API).
// The token is a fine-grained PAT limited to that one repo (Contents: read/write);
// it ships inside the encrypted word file, so only the password holder gets it.
import { emptyFile, mergeFiles, ProgressFile } from "./logic";

export interface SyncConfig {
  repo: string; // "owner/name"
  path: string; // "progress.json"
  token: string;
}

interface Remote {
  file: ProgressFile;
  sha: string | null;
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly kind: "http" | "limit" | "conflict" | "corrupt" = "http",
  ) {
    super(message);
  }
}

// GitHub signals rate limits with 429, or 403 plus these headers (exposed via CORS).
function httpError(res: Response): SyncError {
  const limited =
    res.status === 429 ||
    (res.status === 403 &&
      (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after")));
  return new SyncError(`GitHub ${res.status}`, res.status, limited ? "limit" : "http");
}

export type SyncProblem = "retry" | "auth" | "corrupt" | "other";

// Decide what a failed sync means: retry later, token needs renewing, remote file is broken, or other.
export function classifySyncError(e: unknown): SyncProblem {
  if (!(e instanceof SyncError)) return "retry"; // network failure; backoff is bounded anyway
  if (e.kind === "corrupt") return "corrupt";
  if (e.kind === "limit" || e.kind === "conflict") return "retry";
  // A fine-grained PAT hides a repo it cannot reach behind 404 (a GET 404 is not an error).
  if (e.status === 401 || e.status === 403 || e.status === 404) return "auth";
  if (e.status === 408 || e.status >= 500) return "retry";
  return "other";
}

// Waits before automatic retries after a transient failure; null means stop retrying.
export const RETRY_DELAYS_MS = [5000, 15000, 60000];
export function retryDelay(n: number): number | null {
  return RETRY_DELAYS_MS[n] ?? null;
}

async function api(cfg: SyncConfig, init: RequestInit = {}) {
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${cfg.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers ?? {}),
    },
  });
  return res;
}

export async function pull(cfg: SyncConfig): Promise<Remote> {
  const res = await api(cfg);
  if (res.status === 404) return { file: emptyFile(), sha: null };
  if (!res.ok) throw httpError(res);
  let body: { sha: string };
  let parsed: ProgressFile;
  try {
    body = await res.json();
    parsed = JSON.parse(atob(String((body as { content?: unknown }).content).replace(/\n/g, "")));
  } catch {
    throw new SyncError("Bad progress file", 0, "corrupt");
  }
  const words = (parsed as { words?: unknown } | null)?.words;
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    (words !== undefined && (words === null || typeof words !== "object"))
  ) {
    throw new SyncError("Bad progress file", 0, "corrupt");
  }
  return { file: { ...emptyFile(), ...parsed }, sha: body.sha };
}

async function put(cfg: SyncConfig, file: ProgressFile, sha: string | null) {
  const res = await api(cfg, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "Update progress",
      content: btoa(JSON.stringify(file)), // ASCII only: numbers and keys
      ...(sha ? { sha } : {}),
    }),
  });
  if (!res.ok) throw httpError(res);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Short random pause between conflict retries so two devices do not collide in lockstep.
export function conflictWaitMs(): number {
  return 250 + Math.floor(Math.random() * 500);
}

/**
 * Merge the local copy into the repo and return what is stored there now.
 * Retries when another device wrote in between (sha conflict).
 */
export async function pushMerged(
  cfg: SyncConfig,
  local: ProgressFile,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<ProgressFile> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await pull(cfg);
    const merged = mergeFiles(remote.file, local);
    try {
      await put(cfg, merged, remote.sha);
      return merged;
    } catch (e) {
      const status = e instanceof SyncError ? e.status : 0;
      if (status !== 409 && status !== 422) throw e;
      if (attempt < 2) await wait(conflictWaitMs());
    }
  }
  throw new SyncError("GitHub conflict", 0, "conflict");
}
