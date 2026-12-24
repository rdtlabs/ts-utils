import type { BufferStrategyOptions } from "../buffer/BufferLike.ts";
import type { CancellationToken } from "../cancellation/CancellationToken.ts";
import type { Observable } from "./_rx.types.ts";
import { Done } from "../done.ts";
import { cancellableIterable } from "../cancellation/cancellableIterable.ts";
import { asyncQueue } from "./queue/asyncQueue.ts";
import { Promises } from "./Promises.ts";

/**
 * Converts an Observable into an AsyncIterable.
 *
 * @template T - The type of values emitted by the Observable.
 * @param {Observable<T>} observable - The Observable to convert.
 * @param {Object} [options] - Optional configuration options.
 * @param {BufferStrategyOptions<T>} [options.bufferStrategy] - The buffer strategy options.
 * @param {number} [options.bufferSize] - The buffer size.
 * @param {CancellationToken} [options.cancellationToken] - The cancellation token.
 * @returns {AsyncIterable<T> & Disposable} - The converted AsyncIterable.
 */
export function fromObservable<T>(
  observable: Observable<T>,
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

  const disposables = new Array<() => void>();
  const buffer = asyncQueue<T>({
    bufferSize: options?.bufferSize ?? Infinity,
    bufferStrategy: options?.bufferStrategy,
  });

  disposables.push(() => buffer[Symbol.dispose]());

  // deno-lint-ignore no-explicit-any
  let returnValue: any;
  // boxed so that falsy errors still count as errors
  let thrown: { error: unknown } | undefined;

  const isDone = () => returnValue || thrown;

  // deno-lint-ignore no-explicit-any
  const dispose = (v?: any, failure?: { error: unknown }) => {
    if (isDone()) {
      return;
    }

    thrown = failure;
    if (!thrown) {
      returnValue = {
        done: true,
        value: v,
      };
    }

    for (let i = disposables.length - 1; i >= 0; i--) {
      try {
        disposables[i]();
      } catch {
        // no-op
      }
    }

    disposables.length = 0;

    buffer.close();
  };

  const subscriber = {
    next: (value: T) => {
      if (isDone()) {
        return;
      }
      try {
        buffer.enqueue(value);
      } catch (e) {
        subscriber.error(e);
      }
    },
    error: (e: unknown) => {
      dispose(undefined, { error: e ?? new Error("Observable error") });
    },
    complete: () => {
      dispose();
    },
  };

  disposables.push(observable.subscribe(subscriber));

  const cancellable = cancellableIterable(
    buffer,
    options?.cancellationToken,
  );

  return Object.seal(
    {
      [Symbol.dispose]: () => dispose(Done),
      [Symbol.asyncIterator]: () => {
        const it = cancellable[Symbol.asyncIterator]();
        return {
          next: async () => {
            if (isDone()) {
              if (thrown) {
                throw thrown.error;
              }
              return returnValue;
            }

            try {
              const tpl = await it.next();
              if (tpl.done) {
                // no-op if the source failed while this read was waiting
                dispose(tpl.value);
                if (thrown) {
                  throw thrown.error;
                }
                return returnValue;
              }

              return tpl;
            } catch (e) {
              dispose(undefined, { error: e });
              throw e;
            }
          },
          throw: (e) => {
            dispose(undefined, { error: e });
            return Promises.reject(e);
          },
          // deno-lint-ignore no-explicit-any
          return: (value: any) => {
            dispose(value);

            // returnValue is unset if the source has already failed
            return Promise.resolve(returnValue ?? { done: true, value });
          },
        };
      },
    } as AsyncIterable<T> & Disposable,
  );
}
