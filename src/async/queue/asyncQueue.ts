import {
  QueueClosedError,
  QueueFullError,
  QueueReadOnlyError,
} from "./errors.ts";
import { Deferred } from "../Deferred.ts";
import type { AsyncQueue, QueueOptions } from "./types.ts";
import type { ErrorLike, MaybeResult } from "../../types.ts";
import type { CancellationToken } from "../../cancellation/CancellationToken.ts";
import { CancellationError } from "../../cancellation/CancellationError.ts";
import { createCancellation } from "../../cancellation/createCancellation.ts";
import type { BufferLike } from "../../buffer/BufferLike.ts";
import { Buffer } from "../../buffer/Buffer.ts";
import { createQueue } from "../../Queue.ts";
import { Schedulers } from "../scheduler.ts";

type QueueState = "rw" | "r" | "-rw";

// Queue state constants for better readability
const STATE_READ_WRITE = 0;
const STATE_READ_ONLY = 1;
const STATE_CLOSED = 2;

/**
 * asyncQueue creates a new async queue with the given {@linkcode QueueOptions options}.
 *
 * @example
 * ```typescript
 * const queue = asyncQueue<number>({
 *   bufferSize: 2,
 *   bufferStrategy: "fixed",
 * });
 *
 * queue.enqueue(1);
 * queue.enqueue(2));
 * queue.enqueue(3); // throws QueueFullError
 * queue.setReadOnly();
 *
 * console.log(queue.tryDequeue()); // prints { value: 1, ok: true }
 * console.log(await queue.dequeue()); // prints 2 and closes the queue
 * ```
 *
 * @example
 * ```typescript
 * // Iterating over the queue
 * const queue = asyncQueue<number>();
 * queue.enqueue(1);
 * queue.enqueue(2);
 * queue.enqueue(3);
 *
 * queue.setReadOnly();
 *
 * let count = 1;
 * for await (const item of queue) {
 *   assert(item === count++);
 * }
 *
 * ```
 *
 * @example
 * ```typescript
 * // Awaiting dequeues
 * const queue = asyncQueue<number>();
 * const dequeuers = new Array<Promise<number>>();
 *
 * dequeuers.push(queue.dequeue());
 * dequeuers.push(queue.dequeue());
 * dequeuers.push(queue.dequeue());
 *
 * queueMicrotask(() => queue.enqueue(1));
 * queueMicrotask(() => queue.enqueue(2));
 * queueMicrotask(() => queue.enqueue(3));
 *
 * queue.setReadOnly();
 *
 * const all = await Promise.all(dequeuers);
 *
 * all.forEach((value, index) => {
 *   assert(value === index + 1);
 * });
 *
 * ```
 * @param options: The buffer options used to create the queue.
 */
export function asyncQueue<T>(
  options: QueueOptions<T> = { bufferSize: Infinity } as QueueOptions<T>,
): AsyncQueue<T> {
  const _dequeueAwaiters = new Awaiters<T>();

  const _buffer = _getBufferFromOptions<T>(options);
  const _listeners = new Listeners<T>();
  // Items given back by an iterator that was closed; read before the buffer.
  // They may exceed the buffer size, as they had already left the buffer.
  const _returned: T[] = [];
  // Results given to an iterator's reader, which has not run yet
  const _handedOver = new Map<IteratorYieldResult<T>, CancellationToken>();
  let _onClose: Deferred<void> | undefined;
  let _state = STATE_READ_WRITE;

  function _throwIfClosed(): void {
    if (_state === STATE_CLOSED) {
      throw new QueueClosedError();
    }
  }

  function _throwIfReadOnly(): void {
    _throwIfClosed();
    if (_state === STATE_READ_ONLY) {
      throw new QueueReadOnlyError();
    }
  }

  function _enqueueUnsafe(item: T): void {
    if (_dequeueAwaiters.notifyOne(item)) {
      _listeners.notifyEnqueue(item);
      return;
    }

    try {
      _buffer.write(item);
      _listeners.notifyEnqueue(item);
      // deno-lint-ignore no-explicit-any
    } catch (e: any) {
      throw e.name === "BufferFullError" ? new QueueFullError() : e;
    }
  }

  function _read(): T {
    return _returned.length > 0 ? _returned.shift()! : _buffer.read()!;
  }

  function _confirm(result: IteratorResult<T>): void {
    if (_handedOver.delete(result as IteratorYieldResult<T>)) {
      _listeners.notifyDequeue(result.value);
    }
  }

  /** Takes back the items whose reader has not run yet. */
  function _takeBack(reader: CancellationToken): void {
    const items: T[] = [];
    for (const [result, owner] of _handedOver) {
      if (owner === reader) {
        _handedOver.delete(result);
        items.push(result.value);
        // the promise has already resolved with this object
        Object.assign(result, { done: true, value: undefined });
      }
    }

    _returned.unshift(...items);
    while (_returned.length > 0 && _dequeueAwaiters.notifyOne(_returned[0])) {
      _returned.shift();
    }
  }

  const queue = {
    get isClosed(): boolean {
      return _state === STATE_CLOSED;
    },
    get size(): number {
      return _returned.length + _buffer.size;
    },
    get isEmpty(): boolean {
      return _returned.length === 0 && _buffer.isEmpty;
    },
    get isFull(): boolean {
      return _buffer.isFull;
    },
    get state(): QueueState {
      if (_state === STATE_READ_WRITE) {
        return "rw";
      }

      return _state === STATE_READ_ONLY ? "r" : "-rw";
    },
    close(err?: ErrorLike): void {
      if (_state === STATE_CLOSED) {
        return;
      }

      _state = STATE_CLOSED;
      if (err) {
        _onClose ??= new Deferred<void>();
        // onClose() may never be called, so mark the rejection as handled;
        // callers of onClose() still receive the error
        _onClose.promise.catch(() => {});
        _onClose.reject(err);
      } else {
        _onClose?.resolve();
      }

      // a closed queue cannot take items back
      [..._handedOver.keys()].forEach(_confirm);
      _returned.length = 0;
      _buffer.clear();
      _listeners.clear();

      // Reject all dequeue awaiters
      _dequeueAwaiters.rejectAll(err);
    },
    async onClose(propagateInjectedError?: boolean): Promise<void> {
      if (!_onClose) {
        if (queue.isClosed) {
          return;
        }
        _onClose = new Deferred<void>();
      }

      if (propagateInjectedError === true) {
        return await _onClose.promise;
      }

      try {
        return await _onClose.promise;
      } catch (e) {
        if (!(e instanceof QueueClosedError)) {
          throw e;
        }
      }
    },
    setReadOnly(): void {
      _throwIfClosed();

      _state = STATE_READ_ONLY;

      if (queue.isEmpty) {
        this.close(); // if the buffer is empty, close the queue
      } else {
        _listeners.clearEnqueueListeners();
      }
    },
    tryEnqueue(item: T): boolean {
      if (_state !== STATE_READ_WRITE) {
        return false;
      }

      try {
        _enqueueUnsafe(item);
        return true;
      } catch (e) {
        if (e instanceof QueueFullError) {
          return false;
        }
        throw e;
      }
    },
    enqueue(item: T): void {
      _throwIfReadOnly();
      _enqueueUnsafe(item);
    },
    async dequeue(cancellationToken?: CancellationToken): Promise<T> {
      _throwIfClosed();

      if (cancellationToken?.isCancelled === true) {
        throw cancellationToken.reason;
      }

      if (!queue.isEmpty) {
        return _listeners.notifyDequeue(_read());
      }

      if (_state === STATE_READ_WRITE) {
        const item = await new Promise<T>((resolve, reject) =>
          _dequeueAwaiters.add(resolve, reject, cancellationToken)
        );
        return _listeners.notifyDequeue(item);
      }

      this.close();

      throw new QueueClosedError(
        "Queue is read-only and has been exhausted of its items",
      );
    },
    tryDequeue(): MaybeResult<T> {
      if (!queue.isEmpty) {
        return {
          value: _listeners.notifyDequeue(_read()),
          ok: true,
        };
      }

      if (_state === STATE_READ_ONLY) {
        this.close();
      }

      return { ok: false };
    },
    [Symbol.dispose](): void {
      queue.close();
    },
    [Symbol.asyncIterator](): AsyncIterator<T> {
      // Lets return() withdraw this iterator's waiting reads, which would
      // otherwise take items that nobody receives. The queue stays open, since
      // it may have other readers.
      const reads = createCancellation();
      return {
        next: () => {
          const read = new Promise<IteratorResult<T>>((resolve, reject) => {
            const finish = () => resolve({ done: true, value: undefined });
            const handOver = (value: T) => {
              const result = { done: false as const, value };
              _handedOver.set(result, reads.token);
              resolve(result);
            };

            if (queue.isClosed || reads.token.isCancelled) {
              finish();
            } else if (!queue.isEmpty) {
              handOver(_read());
            } else if (_state === STATE_READ_WRITE) {
              _dequeueAwaiters.add(handOver, (e) => {
                if (e instanceof QueueClosedError || reads.token.isCancelled) {
                  finish();
                } else {
                  reject(e);
                }
              }, reads.token);
            } else {
              queue.close();
              finish();
            }
          });
          // attached first, so it runs right before the reader does
          read.then(_confirm, () => {});
          return read;
        },
        return: (value) => {
          reads.cancel();
          _takeBack(reads.token);
          return Promise.resolve({ done: true, value });
        },
      };
    },
    on(
      event: "dequeue" | "enqueue",
      listener: (item: T) => void,
      once?: boolean,
    ): void {
      _throwIfClosed();
      _listeners.on(event, listener, once);
    },
    off(event: "dequeue" | "enqueue", listener: (item: T) => void): void {
      _throwIfClosed();
      _listeners.off(event, listener);
    },
  };

  return queue;
}

function _getBufferFromOptions<T>(
  options: QueueOptions<T>,
): BufferLike<T> {
  const hasFiniteBufferSize = options?.bufferSize !== Infinity;

  if (hasFiniteBufferSize) {
    return new Buffer<T>(
      options.bufferSize,
      options.bufferStrategy ?? "fixed",
    );
  }

  if (!options?.bufferStrategy) {
    return createQueue<T>().toBufferLike();
  }

  throw new Error("Buffer strategy is not supported for infinite buffer");
}

type Awaiter<T> = {
  resolve: (item: T) => void;
  reject: (reason: unknown) => void;
  isCancelled: boolean;
};

class Awaiters<T> {
  #queue = createQueue<Awaiter<T>>();
  #cancelledCount = 0;

  add(
    resolve: (item: T) => void,
    reject: (reason: unknown) => void,
    cancellationToken?: CancellationToken,
  ): void {
    const awaiter: Awaiter<T> = { resolve, reject, isCancelled: false };
    this.#queue.enqueue(awaiter);

    if (!cancellationToken || cancellationToken.state === "none") {
      return;
    }

    const unregister = cancellationToken.register((token) => {
      awaiter.isCancelled = true;
      this.#cancelledCount++;
      this.#compact();
      reject(token.reason ?? new CancellationError(token));
    });

    awaiter.resolve = (item) => {
      unregister();
      resolve(item);
    };
    awaiter.reject = (reason) => {
      unregister();
      reject(reason);
    };
  }

  rejectAll(err?: ErrorLike): void {
    let awaiter: Awaiter<T> | undefined;
    while ((awaiter = this.#next())) {
      err ??= new QueueClosedError();
      awaiter.reject(err);
    }
  }

  notifyOne(item: T): boolean {
    const awaiter = this.#next();
    awaiter?.resolve(item);
    return awaiter !== undefined;
  }

  /** Removes and returns the first awaiter that is not cancelled. */
  #next(): Awaiter<T> | undefined {
    let awaiter = this.#queue.dequeue();
    while (awaiter?.isCancelled) {
      this.#cancelledCount--;
      awaiter = this.#queue.dequeue();
    }
    return awaiter;
  }

  /**
   * Drops cancelled awaiters once they outnumber the waiting ones, so that they
   * do not pile up while nothing is enqueued.
   */
  #compact(): void {
    if (this.#cancelledCount * 2 <= this.#queue.size) {
      return;
    }

    const waiting = createQueue<Awaiter<T>>();
    let awaiter: Awaiter<T> | undefined;
    while ((awaiter = this.#next())) {
      waiting.enqueue(awaiter);
    }
    this.#queue = waiting;
  }
}

class Listeners<T> {
  readonly #onEnqueueListeners = new EventListeners<T>();
  readonly #onDequeueListeners = new EventListeners<T>();

  private _getEventListeners(event: "dequeue" | "enqueue"): EventListeners<T> {
    return event === "enqueue"
      ? this.#onEnqueueListeners
      : this.#onDequeueListeners;
  }

  on(
    event: "dequeue" | "enqueue",
    listener: (item: T) => void,
    once?: boolean,
  ): void {
    this._getEventListeners(event).add(listener, once);
  }

  off(event: "dequeue" | "enqueue", listener: (item: T) => void): void {
    this._getEventListeners(event).remove(listener);
  }

  notifyEnqueue(item: T): T {
    return this.#onEnqueueListeners.notify(item);
  }

  notifyDequeue(item: T): T {
    return this.#onDequeueListeners.notify(item);
  }

  clearEnqueueListeners(): void {
    this.#onEnqueueListeners.clear();
  }

  clear(): void {
    this.#onEnqueueListeners.clear();
    this.#onDequeueListeners.clear();
  }
}

class EventListeners<T> {
  readonly #listeners = new Array<{ cb: (item: T) => void; once: boolean }>();

  constructor() {
    this.notify = this.notify.bind(this);
  }

  get length(): number {
    return this.#listeners.length;
  }

  clear(): void {
    this.#listeners.length = 0;
  }

  add(listener: (item: T) => void, once?: boolean): void {
    this.remove(listener); // remove if the listeners is already attached
    this.#listeners.push({ cb: listener, once: !!once });
  }

  remove(listener: (item: T) => void): void {
    const index = this.#listeners.findIndex((l) => l.cb === listener);
    if (index !== -1) {
      this.#listeners.splice(index, 1);
    }
  }

  notify(item: T): T {
    // reverse for loop to allow for splicing and act on last listener first semantic
    for (let i = this.#listeners.length - 1; i >= 0; i--) {
      const listener = this.#listeners[i];
      if (listener.once) {
        this.#listeners.splice(i, 1);
      }
      Schedulers.microtask(() => listener.cb(item));
    }

    return item;
  }
}
