import { type ErrorLike, TimeoutInput } from "../types.ts";
import type {
  CancellationController,
  CancellationToken,
} from "./CancellationToken.ts";
import { cancellationSignal } from "./cancellationSignal.ts";
import { startTimer } from "../timer.ts";

/**
 * Creates a cancellation controller that allows you to manage cancellation tokens.
 * @returns The cancellation controller.
 */
export function createCancellation(): CancellationController {
  const abortController = new AbortController();
  const cancellation = cancellationSignal(abortController.signal);

  const controller = Object.freeze({
    get token(): CancellationToken {
      return cancellation;
    },
    cancel(reason?: ErrorLike): void {
      if (!abortController.signal.aborted) {
        abortController.abort(reason);
      }
    },
    cancelAfter(
      timeoutMillis: TimeoutInput,
      reason?: ErrorLike,
    ): Promise<void> {
      if (abortController.signal.aborted) {
        return Promise.resolve();
      }

      const millis = TimeoutInput.deriveTimeout(timeoutMillis);
      if (millis <= 0) {
        controller.cancel(reason);
        return Promise.resolve();
      }

      return new Promise((resolve) => {
        const stopTimer = startTimer(() => {
          try {
            controller.cancel(reason);
          } finally {
            resolve();
            unregister();
          }
        }, millis);

        const unregister = controller.token.register(() => {
          stopTimer();
          resolve();
        });
      });
    },
  });

  return controller;
}
