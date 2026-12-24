import { DisposedError } from "../DisposedError.ts";
import {
  DecryptionError,
  type EncryptedData,
  EncryptionError,
  type EncryptionSource,
} from "./types.ts";
import {
  __decrypt,
  __decryptAsJson,
  __decryptAsString,
  __encrypt,
  __importKeys,
  type __Keys,
} from "./_utils.ts";

const generatedKeyLength = 32;

/**
 * Represents a secret key used for encryption and decryption.
 *
 * Every call to encrypt or decrypt derives a new key from the password with
 * PBKDF2 (600,000 iterations). This is slow on purpose, to make guessing the
 * password expensive: expect tens of milliseconds or more per call, depending on
 * the device. To encrypt many small values, prefer to encrypt them together.
 */
export class Secret {
  static #idCounter = 1;
  #id: number = Secret.#idCounter++;
  #keys: __Keys | undefined;

  private constructor(keys: __Keys) {
    this.#keys = keys;
  }

  toString(): string {
    return `Secret[${this.#id}]`;
  }

  /**
   * Utility method to generate a random key.
   *
   * @returns A randomly generated string value.
   */
  static generateKey(): string {
    const charset =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let result = "";
    const randomArray = globalThis.crypto.getRandomValues(
      new Uint8Array(generatedKeyLength),
    );

    for (let i = 0; i < generatedKeyLength; i++) {
      const randomIndex = randomArray[i] % charset.length;
      result += charset.charAt(randomIndex);
    }

    return result;
  }

  /**
   * Creates a new Secret instance from the given key. Instances are independent of
   * each other, also if they have the same key.
   *
   * @param key - The key used to create the Secret instance.
   * @returns A Secret instance.
   * @throws {TypeError} If the key is empty.
   */
  static of(key: string): Secret {
    return new Secret(__importKeys(key));
  }

  /**
   * Encrypts the given data using the secret key.
   *
   * @param data - The data to be encrypted.
   * @returns A promise that resolves to the encrypted data.
   * @throws {EncryptionError} If an error occurs during encryption.
   * @throws {DisposedError} If the secret was disposed.
   */
  public async encrypt(data: EncryptionSource): Promise<EncryptedData> {
    const keys = this.#getKeys();
    try {
      return await __encrypt(keys, data);
    } catch (e) {
      throw new EncryptionError(e);
    }
  }

  /**
   * Decrypts the given cipher data using the secret key. Data in the old format is
   * accepted too, see {@link EncryptedData}.
   *
   * @param cipherData The encrypted data to be decrypted.
   * @returns A promise that resolves to the decrypted data as an `ArrayBuffer`.
   * @throws {DecryptionError} If an error occurs during decryption.
   * @throws {DisposedError} If the secret was disposed.
   */
  public async decrypt(cipherData: EncryptedData): Promise<ArrayBuffer> {
    const keys = this.#getKeys();
    try {
      return await __decrypt(keys, cipherData);
    } catch (e) {
      throw new DecryptionError(e);
    }
  }

  /**
   * Decrypts the given cipher data and returns the decrypted value as the specified type.
   *
   * @template T - The type of the decrypted value.
   * @param {EncryptedData} cipherData - The cipher data to decrypt.
   * @returns {Promise<T>} - A promise that resolves to the decrypted value of type T.
   * @throws {DecryptionError} - If an error occurs during decryption.
   * @throws {DisposedError} If the secret was disposed.
   */
  public async decryptAs<T>(cipherData: EncryptedData): Promise<T> {
    const keys = this.#getKeys();
    try {
      return await __decryptAsJson<T>(keys, cipherData);
    } catch (e) {
      throw new DecryptionError(e);
    }
  }

  /**
   * Decrypts the given cipher data and returns it as a string.
   *
   * @param cipherData - The encrypted data to decrypt.
   * @returns A promise that resolves to the decrypted string.
   * @throws {DecryptionError} If an error occurs during decryption.
   * @throws {DisposedError} If the secret was disposed.
   */
  public async decryptAsString(cipherData: EncryptedData): Promise<string> {
    const keys = this.#getKeys();
    try {
      return await __decryptAsString(keys, cipherData);
    } catch (e) {
      throw new DecryptionError(e);
    }
  }

  /**
   * Invokes dispose()
   */
  [Symbol.dispose](): void {
    this.dispose();
  }

  /**
   * Drops the keys held by this instance, which cannot be used afterwards. Calls
   * that were already made still complete. Disposing again has no effect.
   */
  dispose(): void {
    this.#keys = undefined;
  }

  #getKeys(): __Keys {
    if (!this.#keys) {
      throw new DisposedError();
    }
    return this.#keys;
  }
}
