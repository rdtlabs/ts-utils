import type { CancellationToken } from "./CancellationToken.ts";
import { __never } from "./_utils.ts";
import { cancellationSignal } from "./cancellationSignal.ts";

/**
 * Combines multiple cancellation tokens into a single cancellation token.
 * Tokens that can never be cancelled are ignored. If none remain, a never-ending
 * cancellation token is returned, and if only one remains, that token is returned.
 * If any token is already cancelled, that token is returned.
 * Otherwise, a new cancellation token is created that is cancelled when any of the
 * provided cancellation tokens are cancelled.
 *
 * @param cancellations - The cancellation tokens to combine.
 * @returns The combined cancellation token.
 */
export function combineTokens(
  ...cancellations: CancellationToken[]
): CancellationToken {
  const tokens = cancellations.filter((c) => c.state !== "none");
  if (tokens.length === 0) {
    return __never;
  }

  if (tokens.length === 1) {
    return tokens[0];
  }

  return tokens.find((c) => c.isCancelled) ??
    cancellationSignal(
      AbortSignal.any(tokens.map((c) => c.toAbortSignal())),
    );
}
