/**
 * A utility for generating random values.
 * @packageDocumentation
 * @module chance
 */
export const chance = Object.freeze({
  random(useBufferCache) {
    if (useBufferCache === true) {
      crypto.getRandomValues(buffer);
      return dataView.getUint32(0) / random_divisor;
    }

    const buf = new Uint8Array(4);
    const view = new DataView(buf.buffer);
    crypto.getRandomValues(buf);
    return view.getUint32(0) / random_divisor;
  },

  string(length) {
    const bytes = new Uint8Array(length);
    let result = "";
    while (result.length < bytes.length) {
      crypto.getRandomValues(bytes);
      for (const byte of bytes) {
        // draw again instead of favouring the first characters
        if (byte < unbiased_limit && result.length < bytes.length) {
          result += charset[byte % charset.length];
        }
      }
    }

    return result;
  },
}) as {
  /**
   * Generates a cryptographically random number in the range 0 <= x < 1.
   *
   * @param useBufferCache - Whether to use a buffer cache for random number generation.
   * @returns The randomly generated number.
   */
  random(useBufferCache?: boolean): number;

  /**
   * Generates a cryptographically random string of the specified length, in which
   * every letter and digit is equally likely.
   *
   * @param length - The length of the random string to generate.
   * @returns The randomly generated string.
   */
  string(length: number): string;
};

const charset =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
// the largest multiple of the charset length that fits a byte
const unbiased_limit = 256 - 256 % charset.length;
const random_divisor = Math.pow(2, 32);
const buffer = new Uint8Array(4);
const dataView = new DataView(buffer.buffer);
