import type { BufferStrategy, BufferStrategySelector } from "./BufferLike.ts";
import { BufferFullError } from "./BufferFullError.ts";

const MIN_SLOTS = 8;
const MAX_IDLE_SLOTS = 1024;

/**
 * A first-in-first-out store that behaves as its strategy says once it holds
 * `capacity` items. Its slots form a ring that grows on demand, so reading and
 * writing take constant time however many items it holds.
 */
export class CircularStore<T> {
  readonly #capacity: number;
  readonly #strategy: BufferStrategy | BufferStrategySelector<T>;
  #slots: Array<T | undefined> = [];
  #head = 0;
  #size = 0;

  constructor(
    capacity: number,
    strategy: BufferStrategy | BufferStrategySelector<T>,
  ) {
    if (typeof strategy !== "function" && !isStrategy(strategy)) {
      throw new TypeError("Invalid strategy");
    }

    this.#capacity = capacity;
    this.#strategy = strategy;
  }

  get size(): number {
    return this.#size;
  }

  get isFull(): boolean {
    return this.#size >= this.#capacity;
  }

  write(value: T): void {
    if (this.isFull) {
      const strategy = typeof this.#strategy === "function"
        ? this.#strategy(value)
        : this.#strategy;
      if (strategy === "drop") {
        return;
      }
      if (strategy === "fixed") {
        throw new BufferFullError();
      }
      if (!isStrategy(strategy)) {
        throw new Error("Invalid strategy");
      }
      this.read(); // "latest" makes room by dropping the oldest
    }

    if (this.#size === this.#slots.length) {
      this.#grow();
    }
    this.#slots[(this.#head + this.#size) % this.#slots.length] = value;
    this.#size++;
  }

  read(): T | undefined {
    if (this.#size === 0) {
      return undefined;
    }

    const value = this.#slots[this.#head];
    this.#slots[this.#head] = undefined; // let go of the value
    this.#head = (this.#head + 1) % this.#slots.length;
    this.#size--;

    if (this.#size === 0 && this.#slots.length > MAX_IDLE_SLOTS) {
      this.clear(); // do not hold on to the memory of a past peak
    }
    return value;
  }

  peek(): T | undefined {
    return this.#slots[this.#head];
  }

  clear(): void {
    this.#slots = [];
    this.#head = 0;
    this.#size = 0;
  }

  /** Doubles the slots of a full ring, moving its oldest item to the front. */
  #grow(): void {
    const slots = this.#slots.slice(this.#head)
      .concat(this.#slots.slice(0, this.#head));
    slots.length = Math.max(MIN_SLOTS, slots.length * 2);
    this.#slots = slots;
    this.#head = 0;
  }
}

function isStrategy(value: unknown): value is BufferStrategy {
  return value === "drop" || value === "latest" || value === "fixed";
}
