import type { BufferStrategyOptions } from "../buffer/BufferLike.ts";
import type { CancellationToken } from "../cancellation/CancellationToken.ts";
import type {
  ObservableInput,
  Unsubscribable,
  Unsubscribe,
} from "./_rx.types.ts";
import { Done } from "../done.ts";
import { cancellableIterable } from "../cancellation/cancellableIterable.ts";
import { closeIterator } from "./closeIterator.ts";
import { asyncQueue } from "./queue/asyncQueue.ts";
import { Promises } from "./Promises.ts";

/**
 * Converts an Observable into an AsyncIterable.
 *
 * The observable is subscribed to at once, not when iteration starts. Items
 * that are buffered when it completes or fails are still delivered; an error is
 * thrown after them. Cancelling, disposing or leaving the loop drops them.
 *
 * @template T - The type of values emitted by the Observable.
 * @param {ObservableInput<T>} observable - The Observable to convert. Its `subscribe`
 * returns a function that unsubscribes, or an object with an `unsubscribe` method
 * as in RxJS.
 * @param {Object} [options] - Optional configuration options.
 * @param {BufferStrategyOptions<T>} [options.bufferStrategy] - The buffer strategy options.
 * @param {number} [options.bufferSize] - The buffer size.
 * @param {CancellationToken} [options.cancellationToken] - The cancellation token.
 * @returns {AsyncIterable<T> & Disposable} - The converted AsyncIterable.
 */
export function fromObservable<T>(
  observable: ObservableInput<T>,
  options?: {
    bufferStrategy?: BufferStrategyOptions<T>;
    bufferSize?: number;
    cancellationToken?: CancellationToken;
  },
): AsyncIterable<T> & Disposable {
  // deno-lint-ignore no-explicit-any
  if (!options && (observable as any)[Symbol.asyncIterator]) {
    return {
      [Symbol.dispose]: () => {},
      [Symbol.asyncIterator]: () => {
        // deno-lint-ignore no-explicit-any
        return (observable as any)[Symbol.asyncIterator]();
      },
    };
  }

  const token = options?.cancellationToken;
  const buffer = asyncQueue<T>({
    bufferSize: options?.bufferSize ?? Infinity,
    bufferStrategy: options?.bufferStrategy,
  });
  const items = cancellableIterable(buffer, token);

  // The source ends when it completes, fails or is released. Items buffered by
  // then can still be read, until iteration has stopped as well.
  let isSourceEnded = false;
  let isStopped = false;
  let subscription: Unsubscribe | Unsubscribable | undefined;
  let unregister: (() => void) | undefined;
  // boxed so that falsy errors still count as errors
  let failure: { error: unknown } | undefined;
  let returnValue: unknown;

  const releaseSource = () => {
    isSourceEnded = true;
    unregister?.();
    const ended = subscription;
    subscription = undefined;
    try {
      if (typeof ended === "function") {
        ended();
      } else {
        ended?.unsubscribe();
      }
    } catch {
      // no-op
    }
  };

  const endSource = (cause?: { error: unknown }) => {
    if (isSourceEnded) {
      return;
    }
    failure = cause;
    releaseSource();
    buffer.setReadOnly();
  };

  const stop = (value?: unknown) => {
    if (isStopped) {
      return;
    }
    isStopped = true;
    returnValue = value;
    releaseSource();
    buffer.close(); // drops unread items
    void closeIterator(items);
  };

  const subscriber = {
    next: (value: T) => {
      if (isSourceEnded) {
        return;
      }
      try {
        buffer.enqueue(value);
      } catch (e) {
        subscriber.error(e);
      }
    },
    error: (e: unknown) => {
      endSource({ error: e ?? new Error("Observable error") });
    },
    complete: () => {
      endSource();
    },
  };

  if (token?.isCancelled) {
    stop();
  } else {
    subscription = observable.subscribe(subscriber);
    if (isSourceEnded) {
      releaseSource(); // it ended before it could be unsubscribed from
    } else {
      unregister = token?.register(() => stop());
    }
  }

  return Object.seal(
    {
      [Symbol.dispose]: () => stop(Done),
      [Symbol.asyncIterator]: () => {
        return {
          next: async () => {
            if (!isStopped) {
              try {
                const result = await items.next();
                if (!result.done) {
                  return result;
                }
              } catch (e) {
                failure ??= { error: e };
              }
              stop();
            }

            if (failure) {
              throw failure.error;
            }
            return { done: true, value: returnValue };
          },
          throw: (e) => {
            failure ??= { error: e };
            stop();
            return Promises.reject(e);
          },
          return: (value: unknown) => {
            stop(value);
            return Promise.resolve({ done: true, value });
          },
        };
      },
    } as AsyncIterable<T> & Disposable,
  );
}
