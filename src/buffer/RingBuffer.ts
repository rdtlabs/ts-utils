import type {
  BufferLike,
  BufferStrategy,
  BufferStrategySelector,
} from "./BufferLike.ts";
import { DisposedError } from "../DisposedError.ts";
import { CircularStore } from "./_CircularStore.ts";

/**
 * A buffer of at most 1024 values of type T.
 *
 * An optional strategy decides what happens when it is full. The default,
 * "fixed", throws; use "latest" to overwrite the oldest value.
 */
export class RingBuffer<T> implements BufferLike<T> {
  readonly #store: CircularStore<T>;
  readonly #capacity: number;
  #disposed = false;

  constructor(
    capacity: number,
    strategy: BufferStrategy | BufferStrategySelector<T> = "fixed",
  ) {
    if (capacity < 1) {
      throw new Error("Buffer size must be at least 1");
    }

    if (capacity === Infinity || capacity > 1024) {
      throw new Error(
        "Buffer size must be finite and less than or equal to 1024",
      );
    }

    if (!Number.isInteger(capacity)) {
      throw new RangeError("Buffer size must be an integer");
    }

    this.#capacity = capacity;
    this.#store = new CircularStore(capacity, strategy);
  }

  write(item: T): void {
    if (this.#disposed) {
      throw new DisposedError();
    }

    this.#store.write(item);
  }

  read(): T | undefined {
    return this.#store.read();
  }

  peek(): T | undefined {
    return this.#store.peek();
  }

  get isEmpty(): boolean {
    return this.#store.size === 0;
  }

  get isFull(): boolean {
    return this.#store.isFull;
  }

  get size(): number {
    return this.#store.size;
  }

  get capacity(): number {
    return this.#capacity;
  }

  clear(): void {
    this.#store.clear();
    this.#disposed = false; // unlike Buffer, clearing makes it usable again
  }

  [Symbol.dispose](): void {
    this.clear();
    this.#disposed = true;
  }

  *[Symbol.iterator](): Iterator<T> {
    if (this.#disposed) {
      throw new DisposedError();
    }

    while (!this.isEmpty) {
      yield this.read()!;
    }
  }
}
