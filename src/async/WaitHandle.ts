import type { CancellationToken } from "../cancellation/CancellationToken.ts";
import type { TimeoutInput } from "../types.ts";

/**
 * Represents a handle that can be used to wait for an asynchronous operation to complete.
 */
export interface WaitHandle {
  /**
   * Waits for the asynchronous operation to complete.
   * @returns A Promise that resolves when the operation is complete.
   */
  wait(): Promise<void>;

  /**
   * Waits for the asynchronous operation to complete, with an optional timeout.
   * If it is `0`, negative or in the past, the wait succeeds only if it can complete at
   * once, for example because a semaphore has a free permit.
   * @param timeout - The timeout value in milliseconds, or a Date or Deadline.
   * @returns A Promise that resolves when the operation is complete, or rejects with a
   * `CancellationError` when the timeout expires.
   */
  wait(timeout?: TimeoutInput): Promise<void>;

  /**
   * Waits for the asynchronous operation to complete, with an optional cancellation token.
   * @param cancellation - The cancellation token.
   * @returns A Promise that resolves when the operation is complete, or rejects with a
   * `CancellationError` when the cancellation token is cancelled.
   */
  wait(cancellation?: CancellationToken): Promise<void>;
}
