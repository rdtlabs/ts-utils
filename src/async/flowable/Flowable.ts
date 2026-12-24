import type { BufferStrategyOptions } from "../../buffer/BufferLike.ts";
import type {
  CancellationController,
  CancellationToken,
} from "../../cancellation/CancellationToken.ts";
import type { FlowProcessor } from "./FlowProcessor.ts";
import type { FlowPublisher } from "./FlowPublisher.ts";
import type { IterableLike } from "../IterableLike.ts";
import type { Observable, ObservableInput } from "../_rx.types.ts";

import {
  CancellationIterableOptions,
  type CancellationIterableOptionsExtended,
} from "../../cancellation/CancellationIterableOptions.ts";
import { cancellableIterable } from "../../cancellation/cancellableIterable.ts";
import { createCancellation } from "../../cancellation/createCancellation.ts";
import { closeIterator } from "../closeIterator.ts";
import { createObservable } from "../createObservable.ts";
import { type EventOptions, fromEvent } from "../fromEvent.ts";
import { toAsyncIterable } from "../fromIterableLike.ts";
import { fromObservable } from "../fromObservable.ts";
import { Maybe } from "../../Maybe.ts";
import { Pipeable } from "../pipeable/Pipeable.ts";
import * as p from "../pipeable/pipeable-funcs.ts";

type FromOptions<T> = {
  bufferStrategy?: BufferStrategyOptions<T>;
  bufferSize?: number;
  cancellationToken?: CancellationToken;
};

/**
 * Utility object for creating flow publishers/processors.
 */
export type Flowable = {
  /**
   * Creates a flow publisher that emits a single value.
   * @param it The value to emit.
   * @returns A flow publisher that emits the provided value.
   */
  single<T>(it: T | PromiseLike<T>): FlowPublisher<T>;

  /**
   * Creates a flow processor that emits values from an iterable.
   * @returns A flow processor that emits values from an iterable.
   */
  of<T>(): FlowProcessor<T, T>;

  /**
   * Creates a flow publisher that emits values from an iterable.
   * @param it The iterable to emit values from.
   * @returns A flow publisher that emits values from the iterable.
   */
  of<T>(it: IterableLike<T>): FlowPublisher<T>;

  /**
   * Concatenates multiple flow publishers into a single flow publisher.
   * @param sources The flow publishers to concatenate.
   * @returns A flow publisher that emits values from all the provided flow publishers.
   */
  concat<T>(...sources: FlowPublisher<T>[]): FlowPublisher<T>;

  /**
   * Creates a flow publisher that emits values from an async generator.
   * @param generator The async generator function.
   * @returns A flow publisher that emits values from the async generator.
   */
  fromGenerator<T>(
    generator: () => AsyncGenerator<T>,
  ): FlowPublisher<T>;

  /**
   * Creates a flow publisher that emits values from an observable.
   * @param observable The observable to emit values from.
   * @param options Additional options for creating the flow publisher.
   * @returns A flow publisher that emits values from the observable.
   */
  fromObservable<T>(
    observable: ObservableInput<T>,
    options?: FromOptions<T>,
  ): FlowPublisher<T>;

  /**
   * Creates a flow publisher that emits values from a DOM event.
   * @param type The type of the DOM event.
   * @param options Additional options for creating the flow publisher.
   * @returns A flow publisher that emits values from the DOM event.
   */
  fromEvent<T extends Event>(
    type: string,
    options?: EventOptions<T>,
  ): FlowPublisher<T>;

  /**
   * Creates a flow publisher that emits values from a window event.
   * @param type The type of the window event.
   * @param options Additional options for creating the flow publisher.
   * @returns A flow publisher that emits values from the window event.
   */
  fromEvent<K extends keyof WindowEventMap>(
    type: K,
    options?: EventOptions<WindowEventMap[K]>,
  ): FlowPublisher<WindowEventMap[K]>;

  /**
   * Creates a flow publisher that emits the events of the given target.
   * @param target The target to listen on.
   * @param type The type of the event.
   * @param options Additional options for creating the flow publisher.
   * @returns A flow publisher that emits values from the event.
   */
  fromEvent<T extends Event>(
    target: EventTarget,
    type: string,
    options?: EventOptions<T>,
  ): FlowPublisher<T>;
};

/**
 * Utility object for creating flow publishers/processors.
 */
export const Flowable = Object.freeze({
  single<T>(it: T | PromiseLike<T>): FlowPublisher<T> {
    return createFlowPublisher<T>(async function* () {
      yield await it;
    });
  },
  of<T>(
    // deno-lint-ignore no-explicit-any
    ...args: any[]
  ): unknown {
    if (args.length === 0) {
      return createFlowProcessor<T>();
    }

    if (args.length > 1) {
      throw new Error("Invalid number of arguments");
    }

    const it = args[0];
    if (!it || typeof it !== "object") {
      throw new Error("Invalid iterable like input type");
    }

    return createFlowPublisher<T>(() => toAsyncIterable<T>(it));
  },
  concat<T>(...sources: FlowPublisher<T>[]): FlowPublisher<T> {
    return createFlowPublisher<T>(() =>
      withdrawable(async function* (token) {
        for (const source of sources) {
          yield* source.toIterable(token);
        }
      })
    );
  },
  fromGenerator<T>(generator: () => AsyncGenerator<T>): FlowPublisher<T> {
    return createFlowPublisher(generator);
  },
  fromObservable<T>(
    observable: ObservableInput<T>,
    options?: FromOptions<T>,
  ): FlowPublisher<T> {
    return Flowable.of(fromObservable<T>(observable, options));
  },
  fromEvent<T extends Event>(
    // deno-lint-ignore no-explicit-any
    ...args: any[]
  ): FlowPublisher<T> {
    return Flowable.of(
      (fromEvent as (...args: unknown[]) => AsyncIterable<T>)(...args),
    );
  },
}) as Flowable;

function createFlowPublisher<T>(
  generator: () => AsyncIterable<T>,
  // deno-lint-ignore no-explicit-any
  connectable: FlowProcessor<any, T> = createFlowProcessor<T>(),
): FlowPublisher<T> {
  const next = <R>(processor: FlowProcessor<unknown, R>): FlowPublisher<R> =>
    // the generator feeds the first stage, so its type is not the output type
    createFlowPublisher<R>(
      generator as unknown as () => AsyncIterable<R>,
      processor,
    );

  const flowable: FlowPublisher<T> = {
    filter: (predicate) => next(connectable.filter(predicate)),
    map: (mapper) => next(connectable.map(mapper)),
    compose: (mapper) => next(connectable.compose(mapper)),
    peek: (cb) => next(connectable.peek(cb)),
    skipUntil: (predicate) => next(connectable.skipUntil(predicate)),
    takeWhile: (predicate) => next(connectable.takeWhile(predicate)),
    resumeOnError: (onError) => next(connectable.resumeOnError(onError)),
    chunk: (size) => next(connectable.chunk(size)),
    pipe: (connectable) => {
      return Flowable.of(
        withdrawable((token) =>
          connectable.toIterable(flowable.toIterable(token))
        ),
      );
    },
    toIterable: (options?) => {
      return connectable.toIterable(
        generator(),
        options as CancellationIterableOptions,
      );
    },
    toArray: (options) => {
      return connectable.toArray(
        generator(),
        options as CancellationIterableOptions,
      );
    },
    forEach: (cb, options) => {
      return connectable.forEach(
        generator(),
        cb,
        options as CancellationIterableOptions,
      );
    },
    toObservable: () => {
      return connectable.toObservable(generator());
    },
    selectFirst: (options) => {
      return connectable.selectFirst(
        generator(),
        options as CancellationIterableOptions,
      );
    },
    selectLast: (options) => {
      return connectable.selectLast(
        generator(),
        options as CancellationIterableOptions,
      );
    },
  };

  return flowable;
}

function createFlowProcessor<S, T = S>(
  // deno-lint-ignore no-explicit-any
  pipeables: ReadonlyArray<Pipeable<any>> = [],
): FlowProcessor<S, T> {
  const next = <R>(
    // deno-lint-ignore no-explicit-any
    stage: Pipeable<any, any>,
  ): FlowProcessor<S, R> => createFlowProcessor<S, R>([...pipeables, stage]);

  const connectable: FlowProcessor<S, T> = {
    filter: (predicate) => next(p.filter(predicate)),
    map: (mapper) => next(p.map(mapper)),
    compose: (mapper) => next(p.compose(mapper)),
    peek: (cb) => next(p.peek(cb)),
    skipUntil: (predicate) => next(p.skipUntil(predicate)),
    takeWhile: (predicate) => next(p.takeWhile(predicate)),
    resumeOnError: (onError) => next(p.resumeOnError(onError)),
    chunk: (size) => next(p.chunk(size)),
    toIterable(input, options) {
      return iterateWithPipelines(input, pipeables, options);
    },
    async toArray(
      input: IterableLike<S>,
      options?: CancellationIterableOptionsExtended,
    ): Promise<T[]> {
      const items: T[] = [];
      for await (
        const item of iterateWithPipelines<S, T>(
          input,
          pipeables,
          options,
          {
            throwOnCancellation: true,
          },
        )
      ) {
        items.push(item);
      }
      return items;
    },
    async forEach(input: IterableLike<S>, cb, options) {
      for await (
        const item of iterateWithPipelines(input, pipeables, options, {
          throwOnCancellation: true,
        })
      ) {
        cb(item as T);
      }
    },
    async selectFirst(input, options) {
      const gen = iterateWithPipelines(input, pipeables, options, {
        throwOnCancellation: true,
      });

      const { value, done } = await gen.next();
      if (!done) {
        await gen.return?.(undefined);
      }

      return Maybe.of(value as T);
    },
    async selectLast(input, options) {
      let lastItem: T | undefined;
      for await (
        const item of iterateWithPipelines(input, pipeables, options, {
          throwOnCancellation: true,
        })
      ) {
        lastItem = item as T;
      }
      return Maybe.of(lastItem);
    },
    toObservable: (input): Observable<T> => {
      let controller: CancellationController;
      const observable = createObservable<T>((subscriber) => {
        controller = createCancellation();
        const { token } = controller;
        void (async () => {
          try {
            for await (
              const item of iterateWithPipelines(input, pipeables, token)
            ) {
              if (subscriber.isCancelled) {
                return;
              }
              subscriber.next(item as T);
            }
            subscriber.complete();
          } catch (error) {
            subscriber.error(error);
          }
        })();
      });

      return {
        subscribe: (subscriber) => {
          const unsubscribe = observable.subscribe(subscriber);
          const { cancel } = controller;
          return () => {
            unsubscribe();
            cancel(); // withdraws a read that is still waiting for the source
          };
        },
      };
    },
  };
  return connectable;
}

function iterateWithPipelines<S, T = S>(
  input: IterableLike<S>,
  pipeables: ReadonlyArray<Pipeable<unknown>>,
  options?: CancellationIterableOptionsExtended,
  defaults?: CancellationIterableOptions,
): AsyncGenerator<T> {
  const resolved = CancellationIterableOptions.from(options, defaults);
  const { token } = resolved;
  const source = token && token.state !== "none"
    ? closeOnCancel(toAsyncIterable(input), token)
    : input;

  return cancellableIterable(
    Pipeable.toIterable<S, T>(source, ...pipeables),
    resolved,
  );
}

/**
 * Lets `return()` interrupt a read that is still waiting, which a generator
 * alone would hold back until the read completes. The token given to `create`
 * is cancelled in that case and has to reach the sources.
 */
function withdrawable<T>(
  create: (token: CancellationToken) => AsyncGenerator<T>,
): AsyncGenerator<T> {
  const { token, cancel } = createCancellation();
  const it = create(token);
  let waiting = 0;
  const track = async (read: Promise<IteratorResult<T>>) => {
    waiting++;
    try {
      return await read;
    } finally {
      waiting--;
    }
  };

  const iterator = {
    [Symbol.asyncIterator]: () => iterator,
    next: () => track(it.next()),
    throw: (e: unknown) => track(it.throw(e)),
    return: (value: unknown) => {
      if (waiting > 0) {
        cancel();
      }
      return it.return(value);
    },
  } as AsyncGenerator<T>;
  return iterator;
}

/**
 * Closes the source as soon as the token is cancelled. The stages between the
 * source and the consumer are generators, which cannot be closed while they
 * wait for a read, so the source has to be closed directly.
 */
async function* closeOnCancel<T>(
  source: AsyncIterable<T>,
  token: CancellationToken,
): AsyncGenerator<T> {
  const it = source[Symbol.asyncIterator]() as AsyncGenerator<T>;
  let isClosed = false;
  const guarded = {
    [Symbol.asyncIterator]: () => guarded,
    next: () => it.next(),
    return: async (value?: unknown) => {
      if (!isClosed) {
        isClosed = true;
        await it.return?.(value);
      }
      return { done: true, value };
    },
    // errors from later stages are offered to the source, if it takes them
    ...(it.throw && { throw: (e: unknown) => it.throw(e) }),
  } as AsyncGenerator<T>;

  const unregister = token.register(() => closeIterator(guarded));
  try {
    if ("throw" in guarded) {
      yield* guarded;
    } else {
      for await (const item of guarded as AsyncIterable<T>) {
        yield item;
      }
    }
  } finally {
    unregister();
  }
}
