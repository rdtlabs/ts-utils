import type { Deadline } from "./deadline.ts";

// deno-lint-ignore no-explicit-any
export type Func = (...args: any[]) => any;
export type Func0<T> = () => T;
export type Func1<T, R> = (t: T) => R;
export type Func2<T, U, R> = (t: T, u: U) => R;
export type Func3<T, U, V, R> = (t: T, u: U, v: V) => R;

// deno-lint-ignore no-explicit-any
export type EventHandler<T = any> = (event: T) => void;
export type Nullable<T> = T | null;
export type Defined<T> = T extends undefined ? never : T;
export type NotNil<T> = T extends null | undefined ? never : T;
export type Nil<T> = T extends null | undefined ? T : never;
export type NonNil<T> = T extends null | undefined ? never : T;
// deno-lint-ignore no-explicit-any
export type Callable<T = any> = () => T;
export type Supplier<T> = () => T;
export type ErrorLike = Error | string;

/**
 * A type representing a value that may or may not be present.
 */
export type MaybeResult<T> = { value: T; ok: true } | {
  value?: undefined;
  ok: false;
};

/**
 * A type representing a time value as a number of milliseconds,
 * Date, or Deadline.
 *
 * As a timeout, `0`, a negative number, a past Date and an expired Deadline have
 * already expired, and `Infinity` never expires. `NaN` and an invalid Date are errors.
 */
export type TimeoutInput = number | Date | Deadline;

/**
 * Utility functions for working with timeouts.
 */
export const TimeoutInput: {
  deriveTimeout(timeout: TimeoutInput): number;
  min(a: TimeoutInput, b?: TimeoutInput): TimeoutInput;
  max(a: TimeoutInput, b?: TimeoutInput): TimeoutInput;
  maxMs(a: TimeoutInput, b?: TimeoutInput): number;
  minMs(a: TimeoutInput, b?: TimeoutInput): number;
} = {
  deriveTimeout(timeout: TimeoutInput): number {
    let millis: number;
    if (timeout instanceof Date) {
      millis = timeout.getTime() - Date.now();
    } else if (typeof timeout === "number") {
      millis = timeout;
    } else {
      millis = timeout?.remainingMillis;
    }

    if (typeof millis !== "number" || Number.isNaN(millis)) {
      throw new TypeError("Invalid timeout");
    }

    return millis;
  },
  max(a: TimeoutInput, b?: TimeoutInput): TimeoutInput {
    const aMillis = this.deriveTimeout(a);
    if (b === undefined) {
      return a;
    }
    const bMillis = this.deriveTimeout(b);
    return aMillis >= bMillis ? a : b;
  },
  min(a: TimeoutInput, b?: TimeoutInput): TimeoutInput {
    const aMillis = this.deriveTimeout(a);
    if (b === undefined) {
      return a;
    }
    const bMillis = this.deriveTimeout(b);
    return aMillis <= bMillis ? a : b;
  },
  maxMs(a: TimeoutInput, b?: TimeoutInput): number {
    const aMillis = this.deriveTimeout(a);
    if (b === undefined) {
      return aMillis;
    }
    const bMillis = this.deriveTimeout(b);
    return Math.max(aMillis, bMillis);
  },
  minMs(a: TimeoutInput, b?: TimeoutInput): number {
    const aMillis = this.deriveTimeout(a);
    if (b === undefined) {
      return aMillis;
    }
    const bMillis = this.deriveTimeout(b);
    return Math.min(aMillis, bMillis);
  },
};
