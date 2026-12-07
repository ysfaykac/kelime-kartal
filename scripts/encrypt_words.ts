// Encrypt data/words.json into public/words.enc.json with the password in $KK_PASSWORD.
// Run: KK_PASSWORD='…' npm run encrypt   (after `npm run words`)
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { open, seal } from "../src/crypto";

const root = resolve(import.meta.dirname, "..");
const password = process.env.KK_PASSWORD;
if (!password || password.length < 8) {
  console.error("Set KK_PASSWORD (at least 8 characters).");
  process.exit(1);
}

const plain = readFileSync(resolve(root, "data/words.json"), "utf8");
JSON.parse(plain); // fail early on a broken file
const sealed = await seal(plain, password);
if ((await open(sealed, password)).text !== plain) throw new Error("round-trip check failed");
writeFileSync(resolve(root, "public/words.enc.json"), JSON.stringify(sealed));
console.log(`wrote public/words.enc.json (${Math.round(sealed.data.length / 1024)} KB, ${sealed.iter} PBKDF2 iterations)`);
