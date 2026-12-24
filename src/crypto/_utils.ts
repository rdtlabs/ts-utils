import type { EncryptedData, EncryptionSource } from "./types.ts";

// Encrypted messages (v2):
//   iv:   12 random bytes
//   data: header (25 bytes) | AES-256-GCM ciphertext and tag
// Header:
//   0   4  magic "TSUE"
//   4   1  version, 2
//   5   4  PBKDF2-HMAC-SHA256 iterations, big-endian
//   9  16  random salt
// The header is authenticated as the additional data of AES-GCM.
//
// The header is part of `data`, not separate fields, so that callers who store
// only `iv` and `data` lose nothing.
//
// The old format (v1) has no header and always has a 16-byte `iv`.
const MAGIC = [0x54, 0x53, 0x55, 0x45];
const VERSION = 2;
const ITERATIONS_OFFSET = 5;
const SALT_OFFSET = 9;
const HEADER_LENGTH = 25;
const TAG_LENGTH = 16;
const IV_LENGTH = 12;
const V1_IV_LENGTH = 16;

// The OWASP Password Storage Cheat Sheet recommends 600,000 (December 2026).
const ITERATIONS = 600_000;
// The count in a message is not trustworthy until the message is decrypted, so
// this limits the work it can ask for. It leaves room to raise ITERATIONS.
const MAX_ITERATIONS = 5_000_000;

/**
 * What is kept of a password: handles whose content cannot be exported.
 */
export type __Keys = {
  /** Input for PBKDF2 */
  password: Promise<CryptoKey>;
  /** The key of the old format, for decrypting only */
  v1: Promise<CryptoKey>;
};

export function __importKeys(secret: string): __Keys {
  if (secret.length === 0) {
    throw new TypeError("Key must not be empty");
  }

  const keys = {
    password: __importKey(secret, "PBKDF2", "deriveKey"),
    v1: __importKey(__v1Key(secret), "AES-GCM", "decrypt"),
  };
  // A failure is reported when the key is used. Without this it would also be an
  // unhandled rejection if the key is not used, or not yet.
  keys.password.catch(() => {});
  keys.v1.catch(() => {});
  return keys;
}

export async function __encrypt(
  keys: __Keys,
  source: EncryptionSource,
): Promise<EncryptedData> {
  // Before the first await, so that later changes by the caller have no effect
  const clearData = __toBytes(source);

  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const header = new Uint8Array(HEADER_LENGTH);
  header.set(MAGIC);
  header[MAGIC.length] = VERSION;
  new DataView(header.buffer).setUint32(ITERATIONS_OFFSET, ITERATIONS);
  globalThis.crypto.getRandomValues(header.subarray(SALT_OFFSET));

  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: header },
    await __deriveKey(keys, header, "encrypt"),
    clearData,
  );

  const data = new Uint8Array(HEADER_LENGTH + encrypted.byteLength);
  data.set(header);
  data.set(new Uint8Array(encrypted), HEADER_LENGTH);
  return { iv: iv.buffer, data: data.buffer };
}

export async function __decrypt(
  keys: __Keys,
  cipherData: EncryptedData,
): Promise<ArrayBuffer> {
  const iv = __copyBytes(cipherData.iv);
  const data = __copyBytes(cipherData.data);

  // There is no second attempt with v1 if v2 fails
  if (
    iv.length === V1_IV_LENGTH || MAGIC.some((byte, i) => data[i] !== byte)
  ) {
    return await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      await keys.v1,
      data,
    );
  }

  if (data.length < HEADER_LENGTH + TAG_LENGTH) {
    throw new Error("Encrypted data is too short");
  }

  const version = data[MAGIC.length];
  if (version !== VERSION) {
    throw new Error(`Encrypted data has unsupported version ${version}`);
  }

  const header = data.subarray(0, HEADER_LENGTH);
  return await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: header },
    await __deriveKey(keys, header, "decrypt"),
    data.subarray(HEADER_LENGTH),
  );
}

export async function __decryptAsString(
  keys: __Keys,
  cipherData: EncryptedData,
): Promise<string> {
  // ignoreBOM means "do not strip a leading byte order mark"
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(
    await __decrypt(keys, cipherData),
  );
}

export async function __decryptAsJson<T>(
  keys: __Keys,
  cipherData: EncryptedData,
): Promise<T> {
  // Strips a leading byte order mark, which JSON.parse rejects
  return JSON.parse(
    new TextDecoder().decode(await __decrypt(keys, cipherData)),
  );
}

async function __deriveKey(
  keys: __Keys,
  header: Uint8Array<ArrayBuffer>,
  usage: KeyUsage,
): Promise<CryptoKey> {
  const iterations = new DataView(header.buffer, header.byteOffset)
    .getUint32(ITERATIONS_OFFSET);
  if (iterations < 1 || iterations > MAX_ITERATIONS) {
    throw new Error(`Encrypted data asks for ${iterations} iterations`);
  }

  return await globalThis.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: header.subarray(SALT_OFFSET),
      iterations,
    },
    await keys.password,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

function __importKey(
  secret: string,
  algorithm: string,
  usage: KeyUsage,
): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    algorithm,
    false,
    [usage],
  ).catch((e) => {
    throw new Error("Failed to create key", { cause: e });
  });
}

/**
 * The old format used the password itself as the key, repeated or cut to 32
 * characters, so different passwords could give the same key.
 */
function __v1Key(secret: string): string {
  return secret.repeat(Math.ceil(32 / secret.length)).substring(0, 32);
}

function __toBytes(source: EncryptionSource): Uint8Array<ArrayBuffer> {
  if (__isBufferSource(source)) {
    return __copyBytes(source);
  }

  if (typeof source === "string") {
    return new TextEncoder().encode(source);
  }

  if (source instanceof Object) {
    return new TextEncoder().encode(JSON.stringify(source));
  }

  throw new Error("Invalid data type");
}

function __copyBytes(source: BufferSource): Uint8Array<ArrayBuffer> {
  return ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
      .slice()
    : new Uint8Array(source).slice();
}

function __isBufferSource(obj: EncryptionSource): obj is BufferSource {
  return obj instanceof ArrayBuffer || ArrayBuffer.isView(obj);
}
