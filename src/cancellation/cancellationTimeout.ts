import type { CancellationToken } from "./CancellationToken.ts";
import { __createToken } from "./_utils.ts";
import { TimeoutInput } from "../types.ts";
import { DisposedError } from "../DisposedError.ts";
import type { Deadline } from "../deadline.ts";
import { startTimer } from "../timer.ts";

/**
 * Creates a cancellation token with a timeout.
 *
 * @param timeoutMillis - The timeout duration in milliseconds.
 * @returns A cancellation token that can be cancelled or disposed.
 */
// deno-fmt-ignore
export function cancellationTimeout(timeoutMillis: number): CancellationToken & Disposable; // deno-fmt-ignore

/**
 * Creates a cancellation token with a timeout.
 *
 * @param date - The date and time when the timeout will occur.
 * @returns A cancellation token that can be cancelled or disposed.
 */
export function cancellationTimeout(date: Date): CancellationToken & Disposable; // deno-fmt-ignore

/**
 * Creates a cancellation token with a timeout.
 *
 * @param deadline - The deadline when the timeout will occur.
 * @returns A cancellation token that can be cancelled or disposed.
 */
export function cancellationTimeout(deadline: Deadline): CancellationToken & Disposable; // deno-fmt-ignore

/**
 * Creates a cancellation token with a timeout. The token is cancelled from the start
 * if the timeout has already expired: `0`, a negative number or a time in the past.
 *
 * @param timeoutInput - The timeout duration or options.
 * @returns A cancellation token that can be cancelled or disposed.
 */
export function cancellationTimeout(timeoutInput: TimeoutInput): CancellationToken & Disposable; // deno-fmt-ignore

export function cancellationTimeout(timeoutInput: TimeoutInput): CancellationToken & Disposable {
  const derivedTimeout = TimeoutInput.deriveTimeout(timeoutInput);
  const abortController = new AbortController();
  const cancellation = __createToken(abortController.signal, {
    [Symbol.dispose]: () => {
      stopTimer();
      abortController.abort(new DisposedError());
    },
  });

  let stopTimer = () => {};
  if (derivedTimeout <= 0) {
    abortController.abort();
  } else {
    stopTimer = startTimer(() => abortController.abort(), derivedTimeout);
  }

  return cancellation as CancellationToken & Disposable;
}
