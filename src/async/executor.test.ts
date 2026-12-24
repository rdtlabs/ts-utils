import { assert, assertEquals, assertRejects } from "@std/assert";
import { executors } from "./executors.ts";
import { signal } from "./Signal.ts";
import { delay } from "./delay.ts";
import { chance } from "../chance.ts";
import { Cancellable } from "../cancellation/Cancellable.ts";
import { CancellationError } from "../cancellation/CancellationError.ts";
import { Deadline } from "../deadline.ts";
import type { Executor } from "./executor.ts";

Deno.test("executor immediate test", () => {
  let hasRun = false;
  executors.immediate.execute(() => {
    hasRun = true;
  });
  assert(hasRun);
});

Deno.test("executor sequential test", async () => {
  const executor = executors.sequential();
  const order: number[] = [];
  const runs = Array.from({ length: 10 }, (_, index) => {
    const record = () => { order.push(index); };
    return executor.execute(async () => {
      if (index % 3 === 0) {
        await executors.task.execute(record);
      } else {
        record();
      }
    });
  });

  for (const [index, run] of runs.entries()) {
    await run;
    assertEquals(order[index], index);
  }
  assertEquals(order, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

Deno.test("executor task/micro/seqential", async () => {
  const executor = executors.sequential();
  const order: number[] = [];
  const runs = Array.from({ length: 10 }, (_, index) => {
    const record = () => { order.push(index); };
    return executor.execute(async () => {
      if (index % 3 === 0) {
        await executors.task.execute(record);
      } else if (index % 3 === 1) {
        await executors.micro.execute(record);
      } else {
        record();
      }
    });
  });

  for (const [index, run] of runs.entries()) {
    await run;
    assertEquals(order[index], index);
  }
  assertEquals(order, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

Deno.test("executor concurrent", async () => {
  let counter = 0;
  const executor = executors.concurrent(3);

  const sig = signal();
  for (let i = 0; i < 10; i++) {
    const index = i;
    executor.execute(async () => {
      await sig.wait();
      counter++;
      if (counter > 3) {
        throw new Error(`[${index}] Counter is greater than 3`);
      }
      await delay(Math.floor(chance.random() * 10));
      counter--;
    });
  }

  sig.notify();

  executor.shutdown();
  await executor.onShutdown();
});

const allExecutors: Record<string, () => Executor> = {
  immediate: () => executors.immediate,
  task: () => executors.task,
  micro: () => executors.micro,
  sequential: () => executors.sequential(),
  sequentialize: () => executors.sequentialize(executors.task),
  concurrent: () => executors.concurrent(1),
  invokeOn: () => ({
    execute: (callable, deadline) => executors.invokeOn(callable, executors.task, deadline),
  }),
  "sequentialize an executor that ignores the token": () =>
    executors.sequentialize({ execute: async (c) => await c() }),
  "invokeOn an executor that ignores the token": () => ({
    execute: (callable, deadline) =>
      executors.invokeOn(callable, { execute: async (c) => await c() }, deadline),
  }),
};

for (const [name, create] of Object.entries(allExecutors)) {
  Deno.test(`executor does not run a callable that is already cancelled: ${name}`, async () => {
    let ran = false;
    for (const input of [Cancellable.cancelled(), 0, -1, new Date(0), Deadline.EXPIRED]) {
      await assertRejects(() => create().execute(() => { ran = true; }, input), CancellationError);
    }
    await delay(5);
    assert(!ran);
    assertEquals(await create().execute(() => 1, Infinity), 1);
  });
}

const oneAtATime: Record<string, () => Executor> = {
  sequential: () => executors.sequential(),
  sequentialize: () => executors.sequentialize(executors.task),
  concurrent: () => executors.concurrent(1),
  invokeOn: () => {
    const pool = executors.concurrent(1);
    return { execute: (callable, deadline) => executors.invokeOn(callable, pool, deadline) };
  },
};

for (const [name, create] of Object.entries(oneAtATime)) {
  Deno.test(`executor waits for a cancelled callable to finish: ${name}`, async () => {
    const executor = create();
    const events: string[] = [];
    const run = (id: string) => async () => {
      events.push(`start${id}`);
      await delay(30);
      events.push(`end${id}`);
    };
    const a = executor.execute(run("A"), 5).catch(() => events.push("rejectedA"));
    const b = executor.execute(run("B"));
    await Promise.all([a, b]);
    assertEquals(events, ["startA", "rejectedA", "endA", "startB", "endB"]);
  });

  Deno.test(`executor rejects a queued callable as soon as it is cancelled: ${name}`, async () => {
    const executor = create();
    const { token, cancel } = Cancellable.create();
    let ran = false;
    const callable = () => { ran = true; };
    const sig = signal();
    const first = executor.execute(() => sig.wait());
    const queued = executor.execute(callable, token);
    cancel();
    await assertRejects(() => queued, CancellationError);
    await assertRejects(() => executor.execute(callable, 0), CancellationError);
    await assertRejects(() => executor.execute(callable, Deadline.after(5)), CancellationError);
    sig.notify();
    await first;
    await executor.execute(() => {});
    assert(!ran);
  });
}

Deno.test("executor sequential starts a timeout in milliseconds when the turn comes", async () => {
  const executor = executors.sequential();
  const first = executor.execute(() => delay(60));
  assertEquals(await executor.execute(() => 1, 30), 1);
  await first;
});

Deno.test("executor sequential continues after failures", async () => {
  const executor = executors.sequential();
  const failures = [
    executor.execute(() => { throw new Error("sync"); }),
    executor.execute(() => Promise.reject(new Error("async"))),
  ];
  const last = executor.execute(() => 3);
  const results = await Promise.allSettled(failures);
  assertEquals(results.map((r) => r.status === "rejected" && r.reason.message), ["sync", "async"]);
  assertEquals(await last, 3);
});
