import type { CancellationToken } from "./CancellationToken.ts";
import type { TimeoutInput } from "../types.ts";
import { __isToken, __never } from "./_utils.ts";
import { cancellationTimeout } from "./cancellationTimeout.ts";

/**
 * Represents an input for cancellation, which can be either a TimeoutInput or a CancellationToken.
 * A timeout of `0`, a negative number or a time in the past acts like a token that is already cancelled.
 */
export type CancellationInput = TimeoutInput | CancellationToken;

/**
 * Provides a utility function to convert a CancellationInput into a CancellationToken.
 * @param input The CancellationInput to convert. Without one, the token is never cancelled.
 * @returns The corresponding CancellationToken.
 */
export const CancellationInput: {
  of(input?: CancellationInput): CancellationToken;
} = {
  of(input?: CancellationInput): CancellationToken {
    if (__isToken(input)) {
      return input;
    }

    return input === undefined || input === null
      ? __never
      : cancellationTimeout(input);
  },
};

/**
 * Runs an operation with the token for a CancellationInput. If that token had to
 * be created from a timeout, its timer is cleared once the operation settles.
 * Errors thrown synchronously by `run` are not turned into rejections.
 * @param input The CancellationInput to convert.
 * @param run The operation to run.
 * @returns The promise returned by the operation.
 */
export function withCancellation<T>(
  input: CancellationInput | undefined,
  run: (token: CancellationToken) => Promise<T>,
): Promise<T> {
  const token = CancellationInput.of(input);
  if (token === input || token.state === "none") {
    return run(token);
  }

  const dispose = () =>
    (token as CancellationToken & Disposable)[Symbol.dispose]();
  try {
    return run(token).finally(dispose);
  } catch (e) {
    dispose();
    throw e;
  }
}
