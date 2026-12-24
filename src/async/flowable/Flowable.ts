import type { BufferStrategyOptions } from "../../buffer/BufferLike.ts";
import type { CancellationToken } from "../../cancellation/CancellationToken.ts";
import type { FlowProcessor } from "./FlowProcessor.ts";
import type { FlowPublisher } from "./FlowPublisher.ts";
import type { IterableLike } from "../IterableLike.ts";
import type { Observable } from "../_rx.types.ts";

import {
  CancellationIterableOptions,
  type CancellationIterableOptionsExtended,
} from "../../cancellation/CancellationIterableOptions.ts";
import { cancellableIterable } from "../../cancellation/cancellableIterable.ts";
import { createObservable } from "../createObservable.ts";
import { type EventOptions, fromEvent } from "../fromEvent.ts";
import { fromIterableLike } from "../fromIterableLike.ts";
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
    observable: Observable<T>,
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

    return createFlowPublisher<T>(() => fromIterableLike<T>(it));
  },
  concat<T>(...sources: FlowPublisher<T>[]): FlowPublisher<T> {
    return createFlowPublisher<T>(async function* () {
      for (const source of sources) {
        yield* source.toIterable();
      }
    });
  },
  fromGenerator<T>(generator: () => AsyncGenerator<T>): FlowPublisher<T> {
    return createFlowPublisher(generator);
  },
  fromObservable<T>(
    observable: Observable<T>,
    options?: FromOptions<T>,
  ): FlowPublisher<T> {
    return Flowable.of(fromObservable<T>(observable, options));
  },
  fromEvent<T extends Event>(
    // deno-lint-ignore no-explicit-any
    ...args: any[]
  ): FlowPublisher<T> {
    return Flowable.of(fromEvent(args[0], args[1]));
  },
}) as Flowable;

function createFlowPublisher<T>(
  generator: () => AsyncGenerator<T>,
  // deno-lint-ignore no-explicit-any
  connectable: FlowProcessor<any, T> = createFlowProcessor<T>(),
): FlowPublisher<T> {
  const next = <R>(processor: FlowProcessor<unknown, R>): FlowPublisher<R> =>
    // the generator feeds the first stage, so its type is not the output type
    createFlowPublisher<R>(
      generator as unknown as () => AsyncGenerator<R>,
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
        connectable.toIterable(
          flowable.toIterable(),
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
      return createObservable<T>((subscriber) => {
        (async () => {
          try {
            for await (
              const item of iterateWithPipelines(input, pipeables)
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
  return cancellableIterable(
    Pipeable.toIterable(input, ...pipeables),
    CancellationIterableOptions.from(options, defaults),
  );
}
