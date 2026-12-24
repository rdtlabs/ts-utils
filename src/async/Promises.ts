import { CancellationError } from "../cancellation/CancellationError.ts";
import type { CancellationToken } from "../cancellation/CancellationToken.ts";
import { Errors } from "../errors/errors.ts";
import { closeIterator } from "./closeIterator.ts";

/**
 * A collection of utility functions for working with Promises.
 * @module Promises
 */
export const Promises = Object.freeze({
  cancellableIterable,
  cancellable: async (p, c) => {
    if (p instanceof Promise) {
      return await raceCancellation([p], c);
    }

    if (c?.isCancelled) {
      throw reasonOf(c);
    }

    return await raceCancellation([p()], c);
  },

  race: (p, c) => raceCancellation(p, c),

  reject: (reason: unknown, altMessage?: string) => {
    return Promise.reject(Errors.resolve(reason, altMessage));
  },
}) as {
  /**
   * Creates an async generator that can be cancelled.
   * @param iterable The iterable to iterate over.
   * @param cancellation The cancellation token to use.
   */
  cancellableIterable<T>(
    iterable: AsyncIterable<T>,
    cancellation?: CancellationToken,
  ): AsyncGenerator<T>;

  /**
   * Creates a cancellable promise that can be cancelled.
   * @param iterable The iterable to iterate over.
   * @param cancellation The cancellation token to use.
   */
  cancellableIterable<T>(
    iterable: AsyncGenerator<T>,
    cancellation?: CancellationToken,
  ): AsyncGenerator<T>;

  /**
   * Creates a cancellable promise that can be cancelled.
   * @param promise The promise to wrap.
   * @param cancellation The cancellation token to use.
   */
  cancellable<T>(
    promise: Promise<T> | (() => Promise<T>),
    cancellation?: CancellationToken,
  ): Promise<T>;

  /**
   * Returns a promise that resolves or rejects with the first settled promise.
   * @param promises the array of promises for use.
   * @param cancellation The cancellation token to use.
   */
  race<T = unknown>(
    promises: Promise<T>[],
    cancellation?: CancellationToken,
  ): Promise<T>;

  /**
   * Returns a promise that rejects with the given reason.
   * @param reason The reason for the rejection.
   * @param altMessage An alternative message to use if the reason is not an Error.
   */
  reject<T = never>(
    reason: unknown,
    altMessage?: string,
  ): Promise<T>;
};

async function* cancellableIterable<T>(
  iterable: AsyncGenerator<T> | AsyncIterable<T>,
  cancellation?: CancellationToken,
): AsyncGenerator<T> {
  if (!cancellation || cancellation.state === "none") {
    return yield* iterable as AsyncGenerator<T>;
  }

  if (cancellation.isCancelled) {
    throw reasonOf(cancellation);
  }

  const it = iterable[Symbol.asyncIterator]();
  let sourceFinished = false;
  let closing: Promise<void> | undefined;
  const close = () => closing ??= closeIterator(it);

  // One listener serves every read. Racing each read against a single
  // long-lived promise would retain memory for every item.
  let interrupt: (reason: Error) => void = () => {};
  const unregister = cancellation.register((t) => {
    interrupt(reasonOf(t));
    void close(); // at once, so that a waiting read cannot take an item any more
  });

  let read = () => it.next();
  try {
    while (true) {
      // check before reading, so that no item is taken and then dropped
      if (cancellation.isCancelled) {
        throw reasonOf(cancellation);
      }

      const result = await new Promise<IteratorResult<T>>((resolve, reject) => {
        interrupt = reject;
        read().then(resolve, (e) => {
          sourceFinished = true;
          reject(e);
        });
      });

      if (result.done) {
        sourceFinished = true;
        return;
      }

      read = () => it.next();
      try {
        yield result.value;
      } catch (e) {
        // offer the consumer's error to the source, as yield* would
        const { throw: rethrow } = it;
        if (!rethrow) {
          throw e;
        }
        read = () => rethrow.call(it, e);
      }
    }
  } finally {
    unregister();
    if (!sourceFinished) {
      const closed = close();
      // A generator queues return() behind a pending next(), so waiting for it
      // after a cancellation could hang
      await (cancellation.isCancelled ? undefined : closed);
    }
  }
}

/**
 * Settles with the first promise to settle, or rejects when the token is cancelled.
 */
function raceCancellation<T>(
  promises: Promise<T>[],
  cancellation?: CancellationToken,
): Promise<T> {
  if (!cancellation || cancellation.state === "none") {
    return Promise.race(promises);
  }

  if (cancellation.isCancelled) {
    // nobody will see these results, so a rejection must not go unhandled
    void Promise.allSettled(promises);
    return Promise.reject(reasonOf(cancellation));
  }

  let unregister!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    unregister = cancellation.register((t) => reject(reasonOf(t)));
  });

  return Promise.race([cancelled, ...promises]).finally(unregister);
}

function reasonOf(cancellation: CancellationToken): Error {
  return cancellation.reason ?? new CancellationError(cancellation);
}
