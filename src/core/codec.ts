/**
 * A codec turns the JSON text of a request or response into an opaque string and back.
 * The same codec must be passed to the client and the server.
 */
export interface CloakCodec {
  encode(plain: string): string | Promise<string>;
  decode(encoded: string): string | Promise<string>;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Url(str: string): Uint8Array {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function keystream(key: Uint8Array, nonce: Uint8Array, length: number): Uint8Array {
  // Simple xorshift stream seeded from key + nonce. Obfuscation only, NOT encryption.
  let h = 2166136261 >>> 0;
  for (const b of key) h = Math.imul(h ^ b, 16777619) >>> 0;
  for (const b of nonce) h = Math.imul(h ^ b, 16777619) >>> 0;
  let x = h || 0x9e3779b9;
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    out[i] = (x ^ key[i % key.length]) & 0xff;
  }
  return out;
}

function randomNonce(): Uint8Array {
  const n = new Uint8Array(8);
  globalThis.crypto.getRandomValues(n);
  return n;
}

/**
 * Built-in obfuscating codec. Payloads in the Network tab become random-looking text, and
 * identical calls look different each time (random nonce).
 *
 * IMPORTANT: this is a deterrent, not security. The key ships to the browser, so anyone
 * determined can decode it. Never rely on it to protect secrets; keep those in actions.
 */
/**
 * @deprecated Not cryptography (FNV + xorshift, no integrity, replayable). Use `secureCodec`.
 */
export function obfuscate(key: string): CloakCodec {
  if (!key) throw new Error("obfuscate(key): key must be a non-empty string");
  const k = enc.encode(key);
  return {
    encode(plain) {
      const data = enc.encode(plain);
      const nonce = randomNonce();
      const ks = keystream(k, nonce, data.length);
      const out = new Uint8Array(nonce.length + data.length);
      out.set(nonce);
      for (let i = 0; i < data.length; i++) out[nonce.length + i] = data[i] ^ ks[i];
      return toB64Url(out);
    },
    decode(encoded) {
      const bytes = fromB64Url(encoded.trim());
      if (bytes.length < 8) throw new Error("Payload too short");
      const nonce = bytes.subarray(0, 8);
      const body = bytes.subarray(8);
      const ks = keystream(k, nonce, body.length);
      const out = new Uint8Array(body.length);
      for (let i = 0; i < body.length; i++) out[i] = body[i] ^ ks[i];
      return dec.decode(out);
    },
  };
}

export interface SecureCodecOptions {
  /** Reject payloads older than this (replay window). Default 5 minutes. */
  maxAgeMs?: number;
}

/**
 * AES-256-GCM codec (WebCrypto). Authenticated, so tampered payloads are rejected, and each
 * payload carries a timestamp so old captures stop working after `maxAgeMs`.
 *
 * Still a deterrent: if the secret ships in your client bundle, anyone can read it.
 * It stops edits and casual replay, not a determined reader of your JS.
 */
export function secureCodec(secret: string, options: SecureCodecOptions = {}): CloakCodec {
  if (!secret) throw new Error("secureCodec(secret): secret must be a non-empty string");
  const maxAge = options.maxAgeMs ?? 5 * 60_000;
  let keyP: Promise<CryptoKey> | undefined;
  const getKey = () =>
    (keyP ??= globalThis.crypto.subtle
      .digest("SHA-256", enc.encode(secret))
      .then((h) => globalThis.crypto.subtle.importKey("raw", h, "AES-GCM", false, ["encrypt", "decrypt"])));
  return {
    async encode(plain) {
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      const data = enc.encode(JSON.stringify({ t: Date.now(), d: plain }));
      const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: "AES-GCM", iv }, await getKey(), data));
      const out = new Uint8Array(12 + ct.length);
      out.set(iv);
      out.set(ct, 12);
      return toB64Url(out);
    },
    async decode(encoded) {
      const bytes = fromB64Url(encoded.trim());
      if (bytes.length < 29) throw new Error("Payload too short");
      const pt = await globalThis.crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(0, 12) },
        await getKey(),
        bytes.slice(12),
      );
      const { t, d } = JSON.parse(dec.decode(pt));
      if (typeof t !== "number" || typeof d !== "string" || Math.abs(Date.now() - t) > maxAge) {
        throw new Error("Payload expired");
      }
      return d;
    },
  };
}
