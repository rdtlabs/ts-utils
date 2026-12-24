import type { CancellationToken } from "../cancellation/CancellationToken.ts";
import type { Observable, Subscriber, Unsubscribe } from "./_rx.types.ts";
import { cancellableIterable } from "../cancellation/cancellableIterable.ts";
import { fromCancellation } from "../cancellation/fromCancellation.ts";

/**
 * Converts an async iterable into an Observable.
 *
 * @template T - The type of elements emitted by the Observable.
 * @param {AsyncIterable<T>} iterable - The async iterable to convert.
 * @param {CancellationToken} [cancellationToken] - Optional cancellation token.
 * @returns {Observable<T>} - The converted Observable.
 */
export function fromAsyncIterable<T>(
  iterable: AsyncIterable<T>,
  cancellationToken?: CancellationToken,
): Observable<T> {
  let isSubscribed = false;
  return {
    subscribe(sub: Subscriber<T>): Unsubscribe {
      if (isSubscribed) {
        throw new Error("Observable already has a subscriber");
      }

      if (!sub) {
        throw new Error("Subscriber is null or undefined");
      }

      isSubscribed = true;
      let isActive = true;
      const finish = () => {
        isActive = false;
        isSubscribed = false;
      };

      // cancelled on unsubscribe, so that a read which is waiting is withdrawn
      const subscription = fromCancellation(cancellationToken);

      (async () => {
        try {
          const items = cancellableIterable(iterable, subscription.token);
          for await (const item of items) {
            if (isActive) {
              sub.next?.(item);
            }
            if (!isActive) {
              return;
            }
          }
          if (isActive) {
            finish();
            sub.complete?.();
          }
        } catch (e) {
          if (isActive) {
            finish();
            sub.error?.(e);
          }
        }
      })().catch(() => {
        console.error("Unhandled error in an observer's error handler");
      });

      return () => {
        if (isActive) {
          finish();
          subscription.cancel();
        }
      };
    },
  };
}
