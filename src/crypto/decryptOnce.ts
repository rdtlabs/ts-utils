import { DecryptionError, type EncryptedData } from "./types.ts";

import { __decryptAsJson, __importKeys } from "./_utils.ts";

export * from "./types.ts";
export * from "./Secret.ts";

/**
 * Decrypts the given encrypted data using the provided key and returns the decrypted result.
 * Data in the old format is accepted too, see {@link EncryptedData}.
 *
 * Every call derives a key from the password, which is slow on purpose, see {@link Secret}.
 *
 * @param key - The encryption key used to decrypt the data.
 * @param data - The encrypted data to be decrypted.
 * @returns A Promise that resolves to the decrypted result.
 * @throws {DecryptionError} If the key is wrong, or the data was changed or is not JSON.
 * @template T - The type of the decrypted result.
 */
export async function decryptOnce<T>(
  key: string,
  data: EncryptedData,
): Promise<T> {
  try {
    return await __decryptAsJson<T>(__importKeys(key), data);
  } catch (e) {
    throw new DecryptionError(e);
  }
}
