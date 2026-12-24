import type {
  BufferLike,
  BufferStrategy,
  BufferStrategySelector,
} from "./BufferLike.ts";
import { DisposedError } from "../DisposedError.ts";
import { CircularStore } from "./_CircularStore.ts";

/**
 * A buffer that can store values of type T. An optional strategy can be
 * specified/provided, else will use an unbounded buffer (e.g., infinite capacity)
 */
export class Buffer<T> implements BufferLike<T> {
  readonly #store: CircularStore<T>;
  #disposed = false;

  constructor(
    capacity = Infinity,
    strategy: BufferStrategy | BufferStrategySelector<T> = "fixed",
  ) {
    if (capacity < 1) {
      throw new Error("Buffer size must be at least 1");
    }

    if (capacity === Infinity) {
      if (typeof strategy === "function") {
        throw new TypeError(
          "Buffer strategy selector cannot be used with infinite capacity",
        );
      }
      strategy = "fixed"; // never full, so the strategy does not matter
    } else if (Number.isNaN(capacity)) {
      throw new TypeError("Buffer size must be a valid number");
    } else if (!Number.isInteger(capacity)) {
      throw new TypeError("Buffer size must be an integer");
    }

    this.#store = new CircularStore(capacity, strategy);
  }

  get size(): number {
    return this.#store.size;
  }

  get isFull(): boolean {
    return this.#store.isFull;
  }

  get isEmpty(): boolean {
    return this.#store.size === 0;
  }

  write(value: T): void {
    if (this.#disposed) {
      throw new DisposedError();
    }

    this.#store.write(value);
  }

  read(): T | undefined {
    return this.#store.read();
  }

  peek(): T | undefined {
    return this.#store.peek();
  }

  clear(): void {
    this.#store.clear();
  }

  [Symbol.dispose](): void {
    if (!this.#disposed) {
      this.#disposed = true;
      this.clear();
    }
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
