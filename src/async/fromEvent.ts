import type { BufferStrategyOptions } from "../buffer/BufferLike.ts";
import { Cancellable } from "../cancellation/Cancellable.ts";
import type { CancellationToken } from "../cancellation/CancellationToken.ts";
import { cancellationSignal } from "../cancellation/cancellationSignal.ts";
import { fromObservable } from "./fromObservable.ts";

/**
 * Options for the event source.
 */
export type EventOptions<T> =
  | boolean
  | (AddEventListenerOptions & {
    bufferStrategy?: BufferStrategyOptions<T>;
    bufferSize?: number;
    cancellationToken?: CancellationToken;
  });

/**
 * Creates an async iterable from the specified event source.
 */
export function fromEvent<T extends Event>(
  type: string,
  options?: EventOptions<T>,
): AsyncIterable<T> & Disposable;

/**
 * Creates an async iterable from a WindowEventMap event source.
 */
export function fromEvent<K extends keyof WindowEventMap>(
  type: K,
  options?: EventOptions<WindowEventMap[K]>,
): AsyncIterable<WindowEventMap[K]> & Disposable;

/**
 * Creates an async iterable from the events of the given target, such as an
 * element, a WebSocket or an AbortSignal.
 */
export function fromEvent<T extends Event>(
  target: EventTarget,
  type: string,
  options?: EventOptions<T>,
): AsyncIterable<T> & Disposable;

/**
 * Overloaded implentation.
 */
export function fromEvent<T extends Event>(
  // deno-lint-ignore no-explicit-any
  ...args: any[]
): AsyncIterable<T> & Disposable {
  const {
    target,
    type,
    options,
    bufferOptions,
  } = getArgs<T>(args);

  return fromObservable<T>({
    subscribe(
      subscriber: { next: (value: T) => void; complete: () => void },
    ): () => void {
      const once = typeof options === "object" && options.once === true;
      const next = (ev: Event) => {
        subscriber.next(ev as T);
        if (once) {
          subscriber.complete();
        }
      };

      target.addEventListener(type, next, options);

      return () => target.removeEventListener(type, next, options);
    },
  }, bufferOptions);
}

const defaultBufferOptions = {
  bufferSize: 1,
  bufferStrategy: "latest",
} as BufferOptions<Event>;

// deno-lint-ignore no-explicit-any, explicit-function-return-type,
function getArgs<T>(args: any[]) {
  const hasTarget = typeof args[0] !== "string";
  const [type, eventOptions, ...rest] = hasTarget ? args.slice(1) : args;
  if (typeof type !== "string" || rest.length > 0) {
    throw new TypeError("Invalid arguments");
  }

  const target: EventTarget = hasTarget ? args[0] : globalThis;
  if (typeof target?.addEventListener !== "function") {
    throw new TypeError(
      hasTarget
        ? "Invalid event target"
        : "The global object is not an event target here, pass a target first",
    );
  }

  if (eventOptions === undefined || typeof eventOptions === "boolean") {
    return {
      target,
      type,
      options: eventOptions,
      bufferOptions: defaultBufferOptions,
    };
  }

  // copy, so the caller's options stay intact and reusable
  const { bufferSize, bufferStrategy, cancellationToken, ...options } =
    (eventOptions ?? {}) as Exclude<EventOptions<T>, boolean>;

  const bufferOptions = {
    bufferSize: bufferSize ?? defaultBufferOptions.bufferSize,
    bufferStrategy: bufferStrategy ?? defaultBufferOptions.bufferStrategy,
    cancellationToken,
  } as BufferOptions<T>;

  return {
    target,
    type,
    options,
    bufferOptions: combineWithSignal(options, bufferOptions),
  };
}

// deno-lint-ignore explicit-function-return-type
function combineWithSignal<T>(
  options?: AddEventListenerOptions,
  bufferOptions?: BufferOptions<T>,
) {
  const signalCancellation = typeof options !== "boolean" && options?.signal
    ? cancellationSignal(options.signal)
    : Cancellable.Never;

  return {
    bufferSize: bufferOptions?.bufferSize ?? 1,
    bufferStrategy: bufferOptions?.bufferStrategy ?? "latest",
    cancellationToken: Cancellable.combine(
      bufferOptions?.cancellationToken ?? Cancellable.Never,
      signalCancellation,
    ),
  };
}

type BufferOptions<T> = {
  bufferStrategy?: BufferStrategyOptions<T>;
  bufferSize?: number;
  cancellationToken?: CancellationToken;
};
