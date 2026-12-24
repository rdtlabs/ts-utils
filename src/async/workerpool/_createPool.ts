import type { WorkerPool, WorkerPoolOptions } from "./WorkerPool.ts";
import { Deferred } from "../Deferred.ts";
import { fromOptions, type Task, TaskQueue } from "./_utils.ts";
import {
  ArgumentNilError,
  QueueLengthExceededError,
  ShutdownError,
} from "../../errors/error.types.ts";

/** Pool state constants for clarity */
const STATE_RUNNING = 0;
const STATE_SHUTTING_DOWN = 1;
const STATE_SHUTDOWN = 2;

type PoolState =
  | typeof STATE_RUNNING
  | typeof STATE_SHUTTING_DOWN
  | typeof STATE_SHUTDOWN;

/** A worker pool whose queued tasks can be withdrawn. */
export interface WithdrawablePool extends WorkerPool {
  /**
   * Submits a task like {@linkcode WorkerPool.submit}.
   * @returns A function that removes the task from the queue. It does nothing once
   * the task has started or was dropped.
   */
  submit(runnable: Task): () => void;
}

/** Creates the pool behind `workerPool` and `jobPool`. */
export function createPool(options?: WorkerPoolOptions): WithdrawablePool {
  const { maxConcurrency, maxQueueLength } = fromOptions(options);
  const queue = new TaskQueue();
  const shutdownDeferred = new Deferred<void>();

  let state: PoolState = STATE_RUNNING;
  let activeCount = 0;

  function tryCompleteShutdown(): void {
    if (state === STATE_SHUTTING_DOWN && activeCount === 0 && queue.isEmpty) {
      state = STATE_SHUTDOWN;
      shutdownDeferred.resolve();
    }
  }

  async function runNext(): Promise<void> {
    while (activeCount < maxConcurrency && !queue.isEmpty) {
      const runnable = queue.shift()!;
      activeCount++;
      try {
        await runnable();
      } catch (err) {
        console.error("Runnable failed", err);
      }
      activeCount--;
    }

    tryCompleteShutdown();
  }

  /** Returns a function that withdraws the task, or undefined if the queue is full. */
  function add(runnable: Task): (() => void) | undefined {
    if (!runnable) {
      throw new ArgumentNilError("Runnable is null or undefined");
    }

    if (state !== STATE_RUNNING) {
      throw new ShutdownError(
        "Cannot submit, pool is shutdown or shutting down",
      );
    }

    if (queue.size >= maxQueueLength) {
      return undefined;
    }

    const withdraw = queue.add(runnable);
    void runNext();
    return withdraw;
  }

  const pool: WithdrawablePool = {
    submit(runnable: Task): () => void {
      const withdraw = add(runnable);
      if (!withdraw) {
        throw new QueueLengthExceededError(
          "Worker pool max queue length reached",
        );
      }
      return withdraw;
    },

    trySubmit(runnable: Task): boolean {
      return add(runnable) !== undefined;
    },

    onShutdown(): Promise<void> {
      return shutdownDeferred.promise;
    },

    shutdown(): void {
      if (pool.isShutdownInitiated) {
        return;
      }

      state = STATE_SHUTTING_DOWN;
      tryCompleteShutdown();
    },

    shutdownNow(): Task[] {
      if (pool.isShutdown) {
        return [];
      }

      const remaining = queue.takeAll();
      state = STATE_SHUTTING_DOWN;
      tryCompleteShutdown();

      return remaining;
    },

    get isShutdownInitiated(): boolean {
      return state !== STATE_RUNNING;
    },

    get isShutdown(): boolean {
      return state === STATE_SHUTDOWN;
    },

    get isFull(): boolean {
      return queue.size >= maxQueueLength;
    },
  };

  return pool;
}
