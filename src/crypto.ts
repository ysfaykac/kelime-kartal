// Password-based encryption of the word list (Web Crypto: PBKDF2-SHA256 -> AES-256-GCM).
// Shared by the browser app (decrypt) and scripts/encrypt_words.ts (encrypt, runs in Node).

export interface Sealed {
  v: 1;
  iter: number;
  salt: string; // base64
  iv: string; // base64
  data: string; // base64 ciphertext + GCM tag
}

const ITERATIONS = 600_000;

const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iter: number, extractable = false) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: iter },
    base,
    { name: "AES-GCM", length: 256 },
    extractable,
    ["encrypt", "decrypt"],
  );
}

export async function seal(plain: string, password: string): Promise<Sealed> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
  return { v: 1, iter: ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(data) };
}

/** Throws if the key is wrong (GCM authentication fails). */
export async function openWithKey(sealed: Sealed, key: CryptoKey): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(sealed.iv) }, key, unb64(sealed.data));
  return new TextDecoder().decode(plain);
}

/** Derive the key from the password and decrypt. Returns the text and the raw key (to remember the device). */
export async function open(sealed: Sealed, password: string): Promise<{ text: string; rawKey: string }> {
  const key = await deriveKey(password, unb64(sealed.salt), sealed.iter, true);
  const text = await openWithKey(sealed, key);
  return { text, rawKey: b64(await crypto.subtle.exportKey("raw", key)) };
}

export function importRawKey(rawKey: string) {
  return crypto.subtle.importKey("raw", unb64(rawKey), "AES-GCM", false, ["decrypt"]);
}
