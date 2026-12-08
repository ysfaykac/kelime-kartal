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
  if (!res.ok) throw new SyncError(`GitHub ${res.status}`, res.status);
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
  if (!res.ok) throw new SyncError(`GitHub ${res.status}`, res.status);
}

/**
 * Merge the local copy into the repo and return what is stored there now.
 * Retries when another device wrote in between (sha conflict).
 */
export async function pushMerged(cfg: SyncConfig, local: ProgressFile): Promise<ProgressFile> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await pull(cfg);
    const merged = mergeFiles(remote.file, local);
    try {
      await put(cfg, merged, remote.sha);
      return merged;
    } catch (e) {
      const status = e instanceof SyncError ? e.status : 0;
      if (status !== 409 && status !== 422) throw e;
    }
  }
  throw new SyncError("GitHub conflict");
}
