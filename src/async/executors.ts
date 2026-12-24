import type { Callable, ErrorLike } from "../types.ts";
import type { CancellationToken } from "../cancellation/CancellationToken.ts";
import {
  type CancellationInput,
  withCancellation,
} from "../cancellation/cancellationInput.ts";
import { JobPool } from "./JobPool.ts";
import { Promises } from "./Promises.ts";
import type { ConcurrentExecutor, Executor } from "./executor.ts";
import { Errors } from "../errors/errors.ts";
import { Schedulers } from "./scheduler.ts";

/**
 * A collection of utility functions for working with executors.
 */
export const executors = Object.freeze({
  concurrent: (maxConcurrency, maxQueueLength) => {
    const pool = new JobPool({
      maxConcurrency: maxConcurrency ?? 4,
      maxQueueLength: maxQueueLength ?? 1024,
    });
    return {
      execute: <T>(
        callable: Callable<T | PromiseLike<T>>,
        deadline?: CancellationToken,
      ) => {
        return pool.submit(callable, deadline);
      },
      shutdown: () => pool.shutdown(),
      onShutdown: () => pool.onShutdown(),
      get isShutdownInitiated() {
        return pool.isShutdownInitiated;
      },
      get isShutdown() {
        return pool.isShutdown;
      },
    };
  },

  sequential: () => executors.sequentialize(executors.immediate),

  sequentialize: (executor) => {
    let lastTurn: Promise<void> = Promise.resolve();

    const enqueue = <T>(
      callable: Callable<T | PromiseLike<T>>,
      deadline?: CancellationInput,
    ) =>
      new Promise<T>((resolve, reject) => {
        lastTurn = lastTurn.then(async () => {
          let running: Promise<T> | undefined;
          try {
            resolve(
              await executors.invokeOn(
                () => running = Promise.resolve(callable()),
                executor,
                deadline,
              ),
            );
          } catch (error) {
            reject(Errors.resolve(error));
          }
          // After a cancellation the callable may still be running
          await Promise.allSettled([running]);
        });
      });

    return {
      execute: (callable, deadline) => {
        // Milliseconds count from the start of the turn. Anything else can
        // expire while waiting for it.
        if (typeof deadline === "number" && deadline > 0) {
          return enqueue(callable, deadline);
        }

        return withCancellation(
          deadline,
          (token) => Promises.cancellable(enqueue(callable, token), token),
        );
      },
    };
  },

  immediate: {
    execute: (callable, cancellation) => {
      return executors.invoke(callable, cancellation);
    },
  } as Executor,

  task: {
    execute: <T>(
      callable: Callable<T | PromiseLike<T>>,
      cancellation?: CancellationInput,
    ) => {
      return new Promise<T>((resolve, reject) => {
        Schedulers.task(
          () => __invoke(callable, resolve, reject, cancellation),
        );
      });
    },
  } as Executor,

  micro: {
    execute: <T>(
      callable: Callable<T | PromiseLike<T>>,
      cancellation?: CancellationInput,
    ) => {
      return new Promise<T>((resolve, reject) => {
        Schedulers.microtask(
          () => __invoke(callable, resolve, reject, cancellation),
        );
      });
    },
  } as Executor,

  invoke: (callable, cancellationInput) => {
    return withCancellation(cancellationInput, (token) => {
      if (token.isCancelled) {
        return Promises.reject(Errors.resolve(token.reason));
      }

      return Promises.cancellable(
        () => {
          const value = callable();
          return value instanceof Promise ? value : Promise.resolve(value);
        },
        token,
      );
    });
  },

  invokeOn: (callable, executor, cancellation) => {
    return __invokeOn(callable, executor ?? executors.immediate, cancellation);
  },
}) as {
  /**
   * @param maxConcurrency The maximum number of tasks that can be executed concurrently. Defaults to 4.
   * @param maxQueueLength The maximum number of tasks that can be queued. Defaults to 1024.
   * @returns An executor that uses a pool of workers to execute tasks concurrently.
   */
  concurrent: (
    maxConcurrency: number,
    maxQueueLength?: number,
  ) => ConcurrentExecutor;

  /**
   * A task starts once the previous one has finished, even if that one was cancelled
   * in the meantime. A task that never finishes therefore blocks all later ones.
   * A deadline in milliseconds counts from the moment the task's turn comes.
   * @returns An executor that executes tasks sequentially.
   */
  sequential: () => Executor;

  /**
   * Like `sequential`, but runs each task on the given executor.
   * @returns An executor that executes tasks sequentially using the given executor.
   */
  sequentialize: (executor: Executor) => Executor;

  /**
   * @returns An executor that is synchronous.
   */
  readonly immediate: Executor;

  /**
   * @returns An executor that uses `setTimeout(fn, 0)` to schedule tasks.
   */
  readonly task: Executor;

  /**
   * @returns An executor that uses `queueMicrotask` to schedule tasks.
   * @see https://developer.mozilla.org/en-US/docs/Web/API/WindowOrWorkerGlobalScope/queueMicrotask
   */
  readonly micro: Executor;

  /**
   * Runs the callable, unless the cancellation input is already cancelled or expired.
   * @returns A promise that resolves with the result of the callable or rejects with an error.
   */
  invoke: <T>(
    callable: Callable<T | PromiseLike<T>>,
    cancellationInput?: CancellationInput,
  ) => Promise<T>;

  /**
   * Runs the callable on the executor, unless the cancellation input is already cancelled or expired.
   * @returns A promise that resolves with the result of the callable or rejects with an error.
   */
  invokeOn: <T>(
    callable: Callable<T | PromiseLike<T>>,
    executor?: Executor,
    cancellationInput?: CancellationInput,
  ) => Promise<T>;
};

const __invoke = <T = void>(
  callable: Callable<T | PromiseLike<T>>,
  resolve: (value: T | PromiseLike<T>) => void,
  reject: (reason: ErrorLike) => void,
  cancellationInput?: CancellationInput,
): void => {
  try {
    executors.invoke(callable, cancellationInput).then(resolve, (error) => {
      reject(Errors.resolve(error));
    });
  } catch (error) {
    reject(Errors.resolve(error));
  }
};

function __invokeOn<T>(
  callable: Callable<T | PromiseLike<T>>,
  executor: Executor,
  deadline?: CancellationInput,
): Promise<T> {
  return withCancellation(deadline, (token) => {
    if (token.isCancelled) {
      return Promise.reject(token.reason);
    }

    // The executor gets the callable itself, not a cancellable wrapper, so that
    // it knows when the callable has really finished. It may ignore the token.
    const result = executor.execute(() => {
      token.throwIfCancelled();
      return callable();
    }, token);
    return Promises.cancellable(result, token);
  });
}
