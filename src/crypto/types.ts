import type { Func } from "../types.ts";

/**
 * An encrypted message. Store both parts, unchanged; neither is secret.
 *
 * The format has changed. `data` now starts with a header that holds the version
 * and what is needed to derive the key from the password, and `iv` has 12 bytes
 * instead of 16. Messages in the old format can still be decrypted but are no
 * longer written. Older versions of this library cannot decrypt new messages.
 *
 * The old format used the password itself as the key, repeated or cut to 32
 * characters. A message encrypted with `"abcabc"` can thus be decrypted with
 * `"abc"`, and guessing passwords is fast. Old messages keep this weakness until
 * they are decrypted and encrypted again.
 */
export type EncryptedData = {
  iv: ArrayBuffer;
  data: ArrayBuffer;
};

export type EncryptionSource =
  | string
  | Uint8Array
  | ArrayBuffer
  | Exclude<object, Func>;

export abstract class CryptoError extends Error {
  protected constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "CryptoError";
    this.cause = cause ?? "cause origin not provided";
  }
}

export class EncryptionError extends CryptoError {
  // deno-lint-ignore no-explicit-any
  constructor(e: any) {
    super(
      e?.message ?? e?.toString() ?? "Failed to encrypt data.",
      e.cause ?? e,
    );
    this.name = "EncryptionError";
  }
}

export class DecryptionError extends CryptoError {
  // deno-lint-ignore no-explicit-any
  constructor(e: any) {
    super(
      e?.message ?? e?.toString() ?? "Failed to decrypt data.",
      e.cause ?? e,
    );
    this.name = "DecryptionError";
  }
}
