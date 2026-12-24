import type { Task } from "./_utils.ts";
import { createPool } from "./_createPool.ts";

export type WorkerPoolOptions = {
  /** Maximum number of concurrent tasks. Defaults to 4. */
  maxConcurrency?: number;
  /** Maximum queue length before rejecting new tasks. Defaults to 1024. */
  maxQueueLength?: number;
};

/**
 * Represents a worker pool that can execute tasks asynchronously.
 */
export interface WorkerPool {
  /**
   * Submits a task to be executed by the worker pool.
   * @param runnable The task to be executed.
   * @throws {QueueLengthExceededError} If the queue is full.
   * @throws {ShutdownError} If the pool is shutting down or shutdown.
   */
  submit(runnable: Task): void;

  /**
   * Tries to submit a task to the worker pool.
   * @param runnable The task to be submitted.
   * @returns A boolean indicating whether the task was successfully submitted.
   * @throws {ArgumentNilError} If runnable is null or undefined.
   * @throws {ShutdownError} If the pool is shutting down or shutdown.
   */
  trySubmit(runnable: Task): boolean;

  /**
   * Initiates the shutdown of the worker pool.
   * Existing tasks will complete, but no new tasks are accepted.
   */
  shutdown(): void;

  /**
   * Returns a promise that resolves when the worker pool has completed its shutdown process.
   * @returns A promise that resolves when the shutdown process is complete.
   */
  onShutdown(): Promise<void>;

  /**
   * Shuts down the worker pool and returns any pending tasks, which will not run.
   * Tasks that are already running continue; `onShutdown()` waits for them.
   * @returns An array of pending tasks that were not executed.
   */
  shutdownNow(): Task[];

  /**
   * Indicates whether the shutdown process has been initiated for the worker pool.
   */
  readonly isShutdownInitiated: boolean;

  /**
   * Indicates whether the worker pool has been shut down.
   */
  readonly isShutdown: boolean;

  /**
   * Indicates whether the worker pool is currently full and cannot accept new tasks.
   */
  readonly isFull: boolean;
}

/**
 * WorkerPool constructor function.
 * Creates a worker pool with the specified options.
 *
 * @param options - The options for the worker pool.
 * @returns The worker pool object.
 */
export const WorkerPool = function (options?: WorkerPoolOptions): {
  new (options?: WorkerPoolOptions): WorkerPool;
} {
  // deno-lint-ignore no-explicit-any
  return workerPool(options) as any;
} as unknown as {
  new (options?: WorkerPoolOptions): WorkerPool;
};

/**
 * Creates a worker pool with the specified options.
 *
 * @param options - The options for the worker pool.
 * @returns The worker pool object.
 */
export function workerPool(options?: WorkerPoolOptions): WorkerPool {
  return createPool(options);
}
