import { assert, assertEquals, assertThrows, assertRejects } from "@std/assert";
import { JobPool } from "./JobPool.ts";
import { signal } from "./Signal.ts";
import { delay } from "./delay.ts";
import { createCancellation } from "../cancellation/createCancellation.ts";
import { CancellationError } from "../cancellation/CancellationError.ts";
import { QueueLengthExceededError, ShutdownError } from "../errors/error.types.ts";
import { chance } from "../chance.ts";

Deno.test("JobPool test", async () => {
  let counter = 0;
  const pool = new JobPool({
    maxConcurrency: 3
  });

  const sig = signal();
  const promises = [];
  for (let i = 0; i < 10; i++) {
    const index = i;
    const job = pool.submit(async () => {
      await sig.wait();
      counter++;
      if (counter > 3) {
        throw new Error(`[${index}] Counter is greater than 3`);
      }
      await delay(Math.floor(chance.random() * 10));
      counter--;
    });

    promises.push(job);
  }

  sig.notify();

  await Promise.all(promises);
});

Deno.test("JobPool sequential test", async () => {
  let counter = 0;
  const pool = new JobPool({
    maxConcurrency: 1
  });

  const sig = signal();
  const promises = [];
  for (let i = 0; i < 10; i++) {
    const index = i;
    const job = pool.submit(async () => {
      await sig.wait();
      await delay(Math.floor(chance.random() * 10));
      if (index !== counter) {
        throw new Error(`[${index}] Execution order is invalid`);
      }
      counter++;
    });

    promises.push(job);
  }

  sig.notify();

  await Promise.all(promises);
});

Deno.test("JobPool fail max queue test", async () => {
  const pool = new JobPool({
    maxConcurrency: 1,
    maxQueueLength: 2
  });

  const sig = signal();
  const promises = new Array<Promise<void>>();

  promises.push(pool.submit(() => sig.wait()));
  promises.push(pool.submit(() => sig.wait()));
  promises.push(pool.submit(() => sig.wait()));

  assertThrows(
    () => {
      promises.push(pool.submit(() => sig.wait()));
    },
    QueueLengthExceededError
  );

  sig.notify();

  await Promise.all(promises);
});

Deno.test("JobPool fail shutdown test", async () => {
  const pool = new JobPool({
    maxConcurrency: 1,
    maxQueueLength: 2
  });

  const sig = signal();

  pool.submit(sig.wait);
  pool.submit(sig.wait);

  pool.shutdownNow();

  sig.notify();

  await assertRejects(
    async () => await pool.submit(sig.wait),
    ShutdownError
  );

  await pool.onShutdown();
});

Deno.test("JobPool shutdownNow test", async () => {
  const pool = new JobPool({
    maxConcurrency: 2,
  });

  const sig = signal();

  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);

  assert(pool.shutdownNow().length === 4);
  sig.notify();
  await pool.onShutdown();
});

Deno.test("JobPool shutdownNow test no max", async () => {
  const pool = new JobPool({
    maxConcurrency: 5,
  });

  const sig = signal();

  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);

  assert(pool.shutdownNow().length === 0);
  sig.notify();
  await pool.onShutdown();
});

Deno.test("JobPool isFull test no max", async () => {
  const pool = new JobPool({
    maxConcurrency: 2,
    maxQueueLength: 3,
  });

  const sig = signal();

  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);
  pool.submit(sig.wait);

  assert(pool.isFull);
  pool.shutdown();
  assert(pool.isShutdownInitiated);

  sig.notify();

  await pool.onShutdown();

  assert(!pool.isFull);
  assert(pool.isShutdown);
});

Deno.test("JobPool cancellation test", async () => {
  let counter = 0;
  const pool = new JobPool({
    maxConcurrency: 2
  });

  const controller = createCancellation();
  const sig = signal();
  for (let i = 0; i < 5; i++) {
    pool.submit(async () => {
      await sig.wait();
      counter++;
    }, controller.token).catch(e => {
      if (e.name !== "CancellationError") {
        throw e;
      }
    });
  }

  controller.cancel();

  sig.notify();

  pool.shutdown();

  await pool.onShutdown();
  assert(counter === 2);
});

Deno.test("JobPool cancelled jobs keep their slot until they finish", async () => {
  const pool = new JobPool({ maxConcurrency: 1 });
  let running = 0;
  let maxRunning = 0;
  const job = async () => {
    maxRunning = Math.max(maxRunning, ++running);
    await delay(30);
    running--;
  };

  const results = await Promise.allSettled([
    pool.submit(job, 5),
    pool.submit(job),
    pool.submit(job),
  ]);

  assertEquals(results.map((r) => r.status), ["rejected", "fulfilled", "fulfilled"]);
  assertEquals(maxRunning, 1);
});

Deno.test("JobPool rejects promptly on cancel, running or queued", async () => {
  const pool = new JobPool({ maxConcurrency: 1 });
  const { token, cancel } = createCancellation();
  let queuedRan = false;
  const running = pool.submit(() => new Promise<void>(() => {}), token);
  const queued = pool.submit(() => { queuedRan = true; }, token);

  cancel();
  await assertRejects(() => running, CancellationError);
  await assertRejects(() => queued, CancellationError);
  assert(!queuedRan);
});

Deno.test("JobPool ignores a job that fails after it was cancelled", async () => {
  const pool = new JobPool({ maxConcurrency: 1 });
  const { token, cancel } = createCancellation();
  const promise = pool.submit(async () => {
    await delay(5);
    throw new Error("too late");
  }, token);
  cancel();
  await assertRejects(() => promise, CancellationError);
  assertEquals(await pool.submit(() => 1), 1);
});

Deno.test("JobPool onShutdown waits for cancelled and running jobs", async () => {
  for (const method of ["shutdown", "shutdownNow"] as const) {
    const pool = new JobPool({ maxConcurrency: 2 });
    let finished = 0;
    const job = async () => {
      await delay(20);
      finished++;
    };
    const cancelled = pool.submit(job, 5);
    const running = pool.submit(job);
    pool[method]();
    assert(pool.isShutdownInitiated);
    assert(!pool.isShutdown);
    await assertRejects(() => cancelled, CancellationError);
    await pool.onShutdown();
    assertEquals(finished, 2, method);
    assert(pool.isShutdown);
    await running;
  }
});

Deno.test("JobPool rejects the jobs that shutdownNow drops", async () => {
  const pool = new JobPool({ maxConcurrency: 1 });
  const sig = signal();
  const running = pool.submit(async () => {
    await sig.wait();
    return "done";
  });
  const job = () => "never";
  const dropped = pool.submit(job);
  const droppedWithTimeout = pool.submit(job, 60_000);

  assertEquals(pool.shutdownNow(), [job, job]);
  await assertRejects(() => dropped, ShutdownError);
  await assertRejects(() => droppedWithTimeout, ShutdownError);

  sig.notify();
  assertEquals(await running, "done");
});

Deno.test("JobPool rejects pending jobs when disposed", async () => {
  const pool = new JobPool({ maxConcurrency: 1 });
  const running = pool.submit(() => delay(1));
  const dropped = pool.submit(() => {});
  pool[Symbol.dispose]();
  await assertRejects(() => dropped, ShutdownError);
  await running;
});

Deno.test("JobPool forgets a queued job once it is cancelled", async () => {
  const pool = new JobPool({ maxConcurrency: 1, maxQueueLength: 3 });
  const sig = signal();
  const ran: string[] = [];
  const job = (name: string) => () => { ran.push(name); };
  const running = pool.submit(() => sig.wait());

  const { token, cancel } = createCancellation();
  const kept = job("kept");
  const last = job("last");
  const cancelled = [pool.submit(job("first"), token)];
  const promises = [pool.submit(kept)];
  cancelled.push(pool.submit(job("third"), token));
  assert(pool.isFull);

  cancel();
  for (const promise of cancelled) {
    await assertRejects(() => promise, CancellationError);
  }
  assert(!pool.isFull);

  promises.push(pool.submit(last), pool.submit(last));
  assert(pool.isFull);
  assertThrows(() => pool.submit(last), QueueLengthExceededError);

  sig.notify();
  await Promise.all([running, ...promises]);
  assertEquals(ran, ["kept", "last", "last"]);
});

Deno.test("JobPool.shutdownNow does not return cancelled jobs", async () => {
  const pool = new JobPool({ maxConcurrency: 1 });
  const sig = signal();
  const running = pool.submit(() => sig.wait());
  const { token, cancel } = createCancellation();
  const kept = () => "kept";
  const dropped = [pool.submit(kept)];
  const cancelled = pool.submit(() => "cancelled", token);
  dropped.push(pool.submit(kept));
  const expired = pool.submit(() => "expired", 1);
  await assertRejects(() => expired, CancellationError);
  cancel();
  await assertRejects(() => cancelled, CancellationError);

  assertEquals(pool.shutdownNow(), [kept, kept]);
  for (const promise of dropped) {
    await assertRejects(() => promise, ShutdownError);
  }
  sig.notify();
  await running;
  await pool.onShutdown();
});

Deno.test("JobPool cancelling a running job does not free its slot or disturb the queue", async () => {
  const pool = new JobPool({ maxConcurrency: 1, maxQueueLength: 1 });
  const sig = signal();
  const { token, cancel } = createCancellation();
  const running = pool.submit(() => sig.wait(), token);
  let ran = false;
  const queued = pool.submit(() => { ran = true; });
  cancel();
  await assertRejects(() => running, CancellationError);
  assert(pool.isFull);
  assert(!ran);
  sig.notify();
  await queued;
  assert(ran);
});
