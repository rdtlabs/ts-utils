import { DeadlineExceededError } from "../deadline.ts";
import { DisposedError } from "../DisposedError.ts";
import type { CancellationToken } from "../cancellation/CancellationToken.ts";
import { Errors } from "../errors/errors.ts";
import { startTimer } from "../timer.ts";
import { TimeoutInput } from "../types.ts";

/**
 * Creates a promise that will complete after the specified delay.
 * @param delayMillis A value representing the delay in milliseconds.
 * @param timeout A value representing the delay as a 'TimeoutInput' (number, Date, Deadline).
 * @param cancellationToken An optional cancellation token that can be used to cancel the delay.
 * @returns A promise that will resolve after the specified delay.
 */
export function delay(
  delayMillis: number,
  cancellationToken?: CancellationToken,
): Promise<void> & Disposable {
  let rej!: (reason: unknown) => void;
  let stopTimer: (() => void) | undefined;
  let unregister: (() => void) | undefined;
  const promise = new Promise<void>((resolve, reject) => {
    if (cancellationToken?.isCancelled === true) {
      reject(Errors.resolve(cancellationToken.reason));
      return;
    }

    stopTimer = startTimer(() => {
      resolve();
      unregister?.();
    }, delayMillis);

    rej = reject;
    if (!cancellationToken || cancellationToken.state === "none") {
      return;
    }

    unregister = cancellationToken.register(() => {
      stopTimer?.();
      reject(Errors.resolve(cancellationToken.reason));
    });
  });

  return Object.defineProperty(promise, Symbol.dispose, {
    value: () => {
      stopTimer?.();
      rej?.(new DisposedError());
      unregister?.();
    },
  }) as Promise<void> & Disposable;
}

/**
 * Creates a promise that will complete after the specified delay, unless the deadline
 * is reached first. As that is known in advance, the promise then rejects at once with
 * a `DeadlineExceededError` instead of waiting for the deadline.
 * @param delayMillis A value representing the delay in milliseconds.
 * @param deadline A value representing the deadline as a 'TimeoutInput' (number, Date, Deadline).
 * `0`, a negative number or a time in the past has already expired. `undefined` and `Infinity` never expire.
 * @param cancellationToken An optional cancellation token that can be used to cancel the delay.
 * @returns A promise that will resolve after the specified delay.
 */
export function delayWithDeadline(
  delayMillis: number,
  deadline?: TimeoutInput,
  cancellationToken?: CancellationToken,
): Promise<void> & Disposable {
  const remainingMillis = TimeoutInput.deriveTimeout(deadline ?? Infinity);
  if (remainingMillis <= delayMillis && remainingMillis !== Infinity) {
    return Object.defineProperty(
      Promise.reject(new DeadlineExceededError()),
      Symbol.dispose,
      {
        value: () => {},
      },
    ) as Promise<void> & Disposable;
  }

  return delay(delayMillis, cancellationToken);
}

/**
 * Calculates an exponential backoff delay with optional jitter.
 * @param attempt The current attempt number (0-based).
 * @param baseDelay The base delay in milliseconds. Default is 100ms.
 * @param maxDelay The maximum delay in milliseconds. Default is 10,000ms.
 * @param jitter The jitter factor (0 to 1). Default is 0.3 (30%).
 * @returns The calculated delay in milliseconds.
 */
export function calculateExponentialDelay(
  attempt: number,
  baseDelay = 100,
  maxDelay = 10000,
  jitter = 0.3,
): number {
  if (attempt <= 0) {
    return 0;
  }

  const delay = Math.min(maxDelay, baseDelay * Math.pow(2, attempt));
  const jitterValue = delay * jitter;
  const minDelay = delay - jitterValue;
  const maxDelayWithJitter = delay + jitterValue;

  const randomBuffer = new Uint32Array(1);
  crypto.getRandomValues(randomBuffer);
  const randomFraction = randomBuffer[0] / (0xFFFFFFFF + 1);

  return Math.floor(
    randomFraction * (maxDelayWithJitter - minDelay + 1) + minDelay,
  );
}
