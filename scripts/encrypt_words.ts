// Encrypt data/words.json into public/words.enc.json with the password in $KK_PASSWORD.
// If data/sync-token.txt exists (fine-grained PAT, Contents read/write on the sync repo only),
// the sync settings are sealed into the same file.
// Run: KK_PASSWORD='…' npm run encrypt   (after `npm run words`)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { open, seal } from "../src/crypto";

const root = resolve(import.meta.dirname, "..");
const password = process.env.KK_PASSWORD;
if (!password || password.length < 8) {
  console.error("Set KK_PASSWORD (at least 8 characters).");
  process.exit(1);
}

const SYNC_REPO = process.env.KK_SYNC_REPO ?? "ysfaykac/kelime-kartal-data";
const data = JSON.parse(readFileSync(resolve(root, "data/words.json"), "utf8"));
const tokenFile = resolve(root, "data/sync-token.txt");
if (existsSync(tokenFile)) {
  const token = readFileSync(tokenFile, "utf8").trim();
  if (!/^github_pat_\w+$/.test(token)) {
    console.error("data/sync-token.txt does not look like a fine-grained token (github_pat_…).");
    process.exit(1);
  }
  data.sync = { repo: SYNC_REPO, path: "progress.json", token };
  console.log(`sync: ${SYNC_REPO}`);
} else {
  console.log("sync: off (no data/sync-token.txt)");
}
const plain = JSON.stringify(data);
const sealed = await seal(plain, password);
if ((await open(sealed, password)).text !== plain) throw new Error("round-trip check failed");
writeFileSync(resolve(root, "public/words.enc.json"), JSON.stringify(sealed));
console.log(`wrote public/words.enc.json (${Math.round(sealed.data.length / 1024)} KB, ${sealed.iter} PBKDF2 iterations)`);
