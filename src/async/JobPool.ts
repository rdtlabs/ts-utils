import type { Callable } from "../types.ts";
import { createPool } from "./workerpool/_createPool.ts";
import { deferred } from "./Deferred.ts";
import {
  type CancellationInput,
  withCancellation,
} from "../cancellation/cancellationInput.ts";
import { ShutdownError } from "../errors/error.types.ts";

/**
 * Represents a job that can be executed asynchronously.
 */
export type Job<T> = Callable<PromiseLike<T> | T>;

/**
 * Represents a pool of jobs that can be submitted and executed asynchronously.
 */
export interface JobPool {
  /**
   * Submits a job to the pool for execution.
   *
   * Cancelling rejects the returned promise at once. A queued job then leaves the
   * queue and never runs, but a running job cannot be interrupted and keeps its slot
   * until it finishes. A job that never finishes therefore keeps its slot forever.
   * @param job The job to be executed.
   * @param cancellation An optional CancellationInput to cancel the job.
   * A timeout counts from submission, so it includes the time spent in the queue.
   * @returns A promise that resolves to the result of the job execution.
   */
  submit<T = void>(job: Job<T>, cancellation?: CancellationInput): Promise<T>;

  /**
   * Initiates the shutdown of the job pool.
   * Once shutdown is initiated, no new jobs can be submitted.
   */
  shutdown(): void;

  /**
   * Returns a promise that resolves when the shutdown process is complete.
   * This includes the completion of all running and pending jobs, and of cancelled
   * jobs that are still running.
   * @returns A promise that resolves when the shutdown process is complete.
   */
  onShutdown(): Promise<void>;

  /**
   * Shuts down the job pool and returns a list of pending jobs, which will not run.
   * The promises returned for them reject with a ShutdownError. Jobs that are
   * already running continue; `onShutdown()` waits for them.
   * @returns An array of pending jobs that were not executed.
   */
  shutdownNow(): Job<unknown>[];

  /**
   * Indicates whether the shutdown process has been initiated.
   */
  readonly isShutdownInitiated: boolean;

  /**
   * Indicates whether the job pool has been fully shut down.
   */
  readonly isShutdown: boolean;

  /**
   * Indicates whether the job pool is currently full and cannot accept new jobs.
   */
  readonly isFull: boolean;

  /**
   * Disposes the job pool, which is the same as calling `shutdownNow()`.
   */
  [Symbol.dispose](): void;
}

/**
 * Creates a job pool with the specified options.
 *
 * @param options - The options for the job pool.
 * @returns The job pool object.
 */
export const JobPool = function (options?: {
  maxConcurrency?: number;
  maxQueueLength?: number;
}): JobPool {
  return jobPool(options);
} as unknown as {
  new (options?: {
    maxConcurrency?: number;
    maxQueueLength?: number;
  }): JobPool;
};

/**
 * Creates a job pool with the specified options.
 *
 * @param options - The options for the job pool.
 * @returns The job pool object.
 */
export function jobPool(options?: {
  maxConcurrency?: number;
  maxQueueLength?: number;
}): JobPool {
  const pool = createPool(options);
  const jobPool = {
    onShutdown: () => pool.onShutdown(),
    shutdown: () => pool.shutdown(),
    shutdownNow: () => {
      const dropped = pool.shutdownNow() as PendingJob[];
      dropped.forEach((pending) => pending.drop());
      return dropped.map((pending) => pending.job);
    },
    [Symbol.dispose]: () => {
      jobPool.shutdownNow();
    },
    get isShutdownInitiated() {
      return pool.isShutdownInitiated;
    },
    get isShutdown() {
      return pool.isShutdown;
    },
    get isFull() {
      return pool.isFull;
    },
    submit: <T>(
      job: Job<T>,
      cancellationInput?: CancellationInput,
    ): Promise<T> => {
      const promise = withCancellation(cancellationInput, (cancellation) => {
        if (cancellation.isCancelled) {
          return Promise.reject(cancellation.reason);
        }

        const result = deferred<T>(cancellation);
        const run = async () => {
          if (cancellation.isCancelled) {
            return;
          }

          try {
            result.resolve(await job());
          } catch (error) {
            result.reject(error);
          }
        };

        const drop = () => {
          result.reject(new ShutdownError("Job dropped, pool was shut down"));
          // Whoever shuts the pool down gets the dropped jobs, so a caller that
          // ignores this promise should not cause an unhandled rejection
          promise.catch(() => {});
        };

        try {
          const withdraw = pool.submit(Object.assign(run, { job, drop }));
          // Frees the place in the queue; does nothing if the job is running
          const unregister = cancellation.register(withdraw);
          result.promise.then(unregister, unregister);
        } catch (error) {
          // The error is thrown to the caller, who never sees this promise
          result.promise.catch(() => {});
          result.reject(error);
          throw error;
        }

        return result.promise;
      });

      return promise;
    },
  };

  return jobPool;
}

type PendingJob = (() => Promise<void>) & {
  job: Job<unknown>;
  drop: () => void;
};
