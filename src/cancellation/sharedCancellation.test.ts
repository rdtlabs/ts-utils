import {
  assert,
  assertEquals,
  assertRejects,
  assertStrictEquals,
  assertThrows,
} from "@std/assert";
import { executors } from "../async/executors.ts";
import { Flowable } from "../async/flowable/Flowable.ts";
import { delay } from "../async/delay.ts";
import { fromAsyncIterable } from "../async/fromAsyncIterable.ts";
import { jobPool } from "../async/JobPool.ts";
import { Promises } from "../async/Promises.ts";
import { AsyncQueue } from "../async/queue/types.ts";
import { mutex } from "../async/Mutex.ts";
import { semaphore } from "../async/Semaphore.ts";
import { signal } from "../async/Signal.ts";
import { waitGroup } from "../async/WaitGroup.ts";
import { Deadline } from "../deadline.ts";
import type { TimeoutInput } from "../types.ts";
import { Cancellable } from "./Cancellable.ts";
import { CancellationError } from "./CancellationError.ts";
import type { CancellationToken } from "./CancellationToken.ts";

const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

/** Counts the abort listeners currently attached to a token. */
function countListeners(token: CancellationToken): () => number {
  const abort = token.toAbortSignal();
  const add = abort.addEventListener.bind(abort);
  const remove = abort.removeEventListener.bind(abort);
  let count = 0;
  // deno-lint-ignore no-explicit-any
  abort.addEventListener = (...args: any) => (count++, (add as any)(...args));
  // deno-lint-ignore no-explicit-any
  abort.removeEventListener = (...args: any) => (count--, (remove as any)(...args));
  return () => count;
}

/** Runs `fn` and returns how many timers of `millis` it left running. */
async function leakedTimers(millis: number, fn: () => Promise<unknown>): Promise<number> {
  const { setTimeout, clearTimeout } = globalThis;
  const live = new Set<unknown>();
  let created = 0;
  // deno-lint-ignore no-explicit-any
  (globalThis as any).setTimeout = (cb: any, ms: number) => {
    const id = setTimeout(cb, ms);
    if (ms > millis / 2 && ms <= millis) {
      live.add(id);
      created++;
    }
    return id;
  };
  // deno-lint-ignore no-explicit-any
  (globalThis as any).clearTimeout = (id: any) => (live.delete(id), clearTimeout(id));
  try {
    await fn();
    assert(created > 0, "no timer was created");
    return live.size;
  } finally {
    Object.assign(globalThis, { setTimeout, clearTimeout });
    live.forEach((id) => clearTimeout(id as number));
  }
}

async function unhandledDuring(fn: () => Promise<unknown>): Promise<number> {
  let count = 0;
  const onUnhandled = (e: Event) => (e.preventDefault(), count++);
  globalThis.addEventListener("unhandledrejection", onUnhandled);
  try {
    await fn();
    await tick(5);
    return count;
  } finally {
    globalThis.removeEventListener("unhandledrejection", onUnhandled);
  }
}

Deno.test("successful operations leave no abort listeners", async () => {
  const { token } = Cancellable.create();
  const count = countListeners(token);
  await Promises.cancellable(Promise.resolve(1), token);
  await Promises.cancellable(() => Promise.resolve(1), token);
  await Promises.race([Promise.resolve(1), tick().then(() => 2)], token);
  await Cancellable.invoke(() => 1, token);
  for await (const _ of Cancellable.iterable([1, 2], token));
  await Flowable.of([1, 2]).map((n) => n).toArray(token);
  assertEquals(count(), 0);
});

Deno.test("Promises.race rejects on cancel even without promises", async () => {
  const controller = Cancellable.create();
  const race = Promises.race([], controller.token);
  controller.cancel();
  await assertRejects(() => race, CancellationError);
});

Deno.test("a cancelled token does not leave the input promise unhandled", async () => {
  const fail = async () => {
    await tick();
    throw new Error("late");
  };
  const token = Cancellable.cancelled();
  const unhandled = await unhandledDuring(async () => {
    await assertRejects(() => Promises.cancellable(fail(), token), CancellationError);
    await assertRejects(() => Promises.race([fail(), fail()], token), CancellationError);
    await assertRejects(() => Cancellable.promise(fail(), token), CancellationError);
  });
  assertEquals(unhandled, 0);
});

Deno.test("numeric timeouts are cleared once the operation settles", async () => {
  const operations: Record<string, () => Promise<unknown>> = {
    invoke: () => Cancellable.invoke(() => 1, 60_000),
    invokeFailure: () => Cancellable.invoke(() => Promise.reject(1), 60_000).catch(() => {}),
    immediate: () => executors.immediate.execute(() => 1, 60_000),
    task: () => executors.task.execute(() => 1, 60_000),
    sequential: () => executors.sequential().execute(() => 1, 60_000),
    invokeOn: () => executors.invokeOn(() => 1, executors.micro, 60_000),
    jobPool: () => jobPool().submit(() => 1, 60_000),
    semaphore: () => semaphore(1).wait(60_000),
    signal: () => {
      const s = signal();
      const waiting = s.wait(60_000);
      s.notify();
      return waiting;
    },
  };
  for (const [name, run] of Object.entries(operations)) {
    assertEquals(await leakedTimers(60_000, run), 0, name);
  }
});

Deno.test("a full job pool still throws synchronously and clears the timer", async () => {
  const pool = jobPool({ maxConcurrency: 1, maxQueueLength: 1 });
  const gate = signal();
  const jobs = [pool.submit(() => gate.wait()), pool.submit(() => {})];
  const leaked = await leakedTimers(60_000, () => {
    let threw = false;
    try {
      pool.submit(() => {}, 60_000);
    } catch {
      threw = true;
    }
    assert(threw);
    return Promise.resolve();
  });
  assertEquals(leaked, 0);
  gate.notify();
  await Promise.all(jobs);
});

Deno.test("combine keeps the reason", () => {
  const parent = Cancellable.create();
  const child = Cancellable.from(parent.token);
  const why = new Error("why");
  parent.cancel(why);
  assertStrictEquals(child.token.reason?.cause, why);
  assertStrictEquals(child.token.toAbortSignal().reason, why);
});

Deno.test("combine cancels with whichever timeout expires first", async () => {
  using early = Cancellable.timeout(40);
  await tick(30);
  using late = Cancellable.timeout(35); // shorter, but expires later
  const combined = Cancellable.combine(early, late);
  await new Promise<void>((r) => early.register(() => r()));
  assert(combined.isCancelled);
  assert(!late.isCancelled);
});

Deno.test("combine follows every timeout token", () => {
  using a = Cancellable.timeout(60_000);
  const b = Cancellable.timeout(120_000);
  const combined = Cancellable.combine(a, b);
  b[Symbol.dispose]();
  assert(combined.isCancelled);
});

Deno.test("combine ignores tokens that never cancel", () => {
  const { token } = Cancellable.create();
  assertStrictEquals(Cancellable.combine(Cancellable.Never, token), token);
  assertStrictEquals(Cancellable.combine(Cancellable.Never, Cancellable.Never), Cancellable.Never);
});

Deno.test("long timeouts do not fire at once", async () => {
  using long = Cancellable.timeout(2 ** 31);
  using date = Cancellable.timeout(new Date(Date.now() + 30 * 86_400_000));
  using forever = Cancellable.timeout(Infinity);
  const controller = Cancellable.create();
  const after = controller.cancelAfter(2 ** 31);
  let delayed = false;
  const waiting = delay(2 ** 31);
  waiting.then(() => delayed = true, () => {});

  await tick(20);
  assert(!long.isCancelled && !date.isCancelled && !forever.isCancelled);
  assert(!controller.token.isCancelled && !delayed);

  waiting[Symbol.dispose]();
  controller.cancel();
  await after;
});

function trackedSource() {
  const state = { closed: false };
  async function* source() {
    try {
      for (let i = 1;; i++) {
        yield i;
      }
    } finally {
      state.closed = true;
    }
  }
  return { state, source };
}

Deno.test("breaking out of a cancellable iterable closes the source", async () => {
  const { state, source } = trackedSource();
  for await (const _ of Cancellable.iterable(source(), Cancellable.create().token)) {
    break;
  }
  assert(state.closed);

  const flow = trackedSource();
  await Flowable.of(flow.source()).map((n) => n).selectFirst(Cancellable.create().token);
  assert(flow.state.closed);
});

Deno.test("cancelling a cancellable iterable closes the source", async () => {
  const { state, source } = trackedSource();
  const controller = Cancellable.create();
  for await (const _ of Cancellable.iterable(source(), controller.token)) {
    controller.cancel();
  }
  await tick();
  assert(state.closed);
});

Deno.test("cancelling does not wait for a source that is stuck", async () => {
  async function* stuck() {
    await new Promise(() => {});
    yield 1;
  }
  const controller = Cancellable.create();
  const reading = Flowable.of(stuck()).map((n) => n).toArray(controller.token);
  await tick();
  controller.cancel();
  await assertRejects(() => reading, CancellationError);
});

Deno.test("cancelling between items does not take another one", async () => {
  const queue = new AsyncQueue<number>();
  [1, 2, 3].forEach((n) => queue.enqueue(n));
  const controller = Cancellable.create();
  for await (const _ of Cancellable.iterable(queue, controller.token)) {
    controller.cancel();
  }
  assertEquals(queue.tryDequeue(), { value: 2, ok: true });
});

const waitingReads: Record<string, (q: AsyncQueue<string>, t: CancellationToken) => Promise<unknown>> = {
  iterable: async (q, t) => {
    for await (const _ of Cancellable.iterable(q, t));
  },
  "Flowable without stages": (q, t) => Flowable.of(q).toArray(t),
  "Flowable with stages": (q, t) => Flowable.of(q).filter(() => true).map((s) => s).chunk(2).toArray(t),
  "Flowable.concat": (q, t) => Flowable.concat(Flowable.of(q).map((s) => s)).toArray(t),
  "Flowable.pipe": (q, t) => Flowable.of(q).map((s) => s).pipe(Flowable.of<string>().map((s) => s)).toArray(t),
  "nested concat and pipe": (q, t) =>
    Flowable.concat(Flowable.concat(Flowable.of(q)).pipe(Flowable.of<string>())).toArray(t),
};

for (const [name, read] of Object.entries(waitingReads)) {
  Deno.test(`cancelling a waiting read keeps the next queue item: ${name}`, async () => {
    const queue = new AsyncQueue<string>();
    const controller = Cancellable.create();
    const reading = read(queue, controller.token).catch(() => {});
    await tick();
    controller.cancel();
    queue.enqueue("A"); // in the same tick, before the reader has unwound
    await reading;
    assertEquals(queue.tryDequeue(), { value: "A", ok: true });
  });

  Deno.test(`cancelling keeps items enqueued just before: ${name}`, async () => {
    const queue = new AsyncQueue<string>();
    const controller = Cancellable.create();
    const reading = read(queue, controller.token).catch(() => {});
    await tick();
    queue.enqueue("A");
    queue.enqueue("B");
    controller.cancel();
    assertEquals(queue.size, 2);
    await reading;
    assertEquals(queue.tryDequeue(), { value: "A", ok: true });
    assertEquals(queue.tryDequeue(), { value: "B", ok: true });
  });
}

Deno.test("an item is never lost however soon the cancel follows it", async () => {
  for (let microtasks = 0; microtasks < 12; microtasks++) {
    const queue = new AsyncQueue<string>();
    const controller = Cancellable.create();
    const seen: string[] = [];
    const reading = (async () => {
      for await (const s of Cancellable.iterable(queue, controller.token)) {
        seen.push(s);
      }
    })();
    await tick();
    queue.enqueue("A");
    for (let i = 0; i < microtasks; i++) {
      await undefined;
    }
    controller.cancel();
    await reading;
    const left = queue.tryDequeue();
    assertEquals([...seen, ...(left.ok ? [left.value] : [])], ["A"], `${microtasks}`);
  }
});

Deno.test("an item given back goes to the next waiting reader", async () => {
  const queue = new AsyncQueue<string>();
  const dequeued: string[] = [];
  queue.on("dequeue", (s) => dequeued.push(s));
  const it = queue[Symbol.asyncIterator]();
  const withdrawn = it.next();
  const waiting = queue.dequeue();
  queue.enqueue("A");
  it.return!();
  assertEquals(await withdrawn, { value: undefined, done: true });
  assertEquals(await waiting, "A");
  await tick();
  assertEquals(dequeued, ["A"]);
});

Deno.test("closing the queue does not take back items already handed over", async () => {
  const queue = new AsyncQueue<string>();
  const dequeued: string[] = [];
  queue.on("dequeue", (s) => dequeued.push(s));
  queue.enqueue("A");
  queue.setReadOnly();
  const it = queue[Symbol.asyncIterator]();
  const reads = [it.next(), it.next()]; // the second one closes the queue
  it.return!();
  assertEquals(await Promise.all(reads), [
    { value: "A", done: false },
    { value: undefined, done: true },
  ]);
  await tick();
  assertEquals(dequeued, ["A"]);
});

Deno.test("breaking out of concat and pipe waits for the source to close", async () => {
  const slowToClose = (state: { closed: boolean }) =>
    Flowable.fromGenerator(async function* () {
      try {
        yield 1;
        yield 2;
      } finally {
        await tick(5);
        state.closed = true;
      }
    });
  for (
    const wrap of [
      (f: ReturnType<typeof slowToClose>) => Flowable.concat(f),
      (f: ReturnType<typeof slowToClose>) => f.pipe(Flowable.of<number>()),
    ]
  ) {
    const state = { closed: false };
    for await (const _ of wrap(slowToClose(state)).toIterable()) {
      break;
    }
    assert(state.closed);
  }
});

Deno.test("later errors still reach resumeOnError through concat and pipe", async () => {
  const oddOnly = (n: number) => {
    if (n % 2 === 0) {
      throw new Error("even");
    }
    return n;
  };
  const source = () => Flowable.of([1, 2, 3]).resumeOnError();
  for (const token of [undefined, Cancellable.create().token]) {
    assertEquals(await Flowable.concat(source()).map(oddOnly).toArray(token), [1, 3]);
    assertEquals(
      await source().pipe(Flowable.of<number>().map(oddOnly)).toArray(token),
      [1, 3],
    );
  }
});

Deno.test("unsubscribing withdraws a waiting read", async () => {
  const observables = {
    fromAsyncIterable: (q: AsyncQueue<string>) => fromAsyncIterable(q),
    toObservable: (q: AsyncQueue<string>) => Flowable.of(q).map((s) => s).toObservable(),
  };
  for (const [name, observe] of Object.entries(observables)) {
    const queue = new AsyncQueue<string>();
    const seen: string[] = [];
    const unsubscribe = observe(queue).subscribe({
      next: (s) => seen.push(s),
      complete: () => seen.push("complete"),
      error: () => seen.push("error"),
    });
    await tick();
    unsubscribe();
    queue.enqueue("A");
    await tick();
    assertEquals(seen, [], name);
    assertEquals(queue.tryDequeue(), { value: "A", ok: true }, name);
  }
});

Deno.test("fromAsyncIterable delivers only to the current observer after resubscribing", async () => {
  const queue = new AsyncQueue<number>();
  const observable = fromAsyncIterable(queue);
  const first: number[] = [];
  const second: number[] = [];
  observable.subscribe({ next: (n) => first.push(n) })();
  const unsubscribe = observable.subscribe({ next: (n) => second.push(n) });
  [1, 2, 3].forEach((n) => queue.enqueue(n));
  await tick();
  unsubscribe();
  assertEquals([first, second], [[], [1, 2, 3]]);
});

Deno.test("closing a queue iterator leaves the queue open for other readers", async () => {
  const queue = new AsyncQueue<number>();
  const a = queue[Symbol.asyncIterator]();
  const b = queue[Symbol.asyncIterator]();
  const readA = a.next();
  const readB = b.next();
  await a.return?.();
  queue.enqueue(1);
  assertEquals((await readA).done, true);
  assertEquals(await readB, { value: 1, done: false });
  assert(!queue.isClosed);
});

Deno.test("cancelled dequeues do not disturb the order of waiting ones", async () => {
  const queue = new AsyncQueue<number>();
  const controller = Cancellable.create();
  const kept: Promise<number>[] = [];
  const cancelled: Promise<number>[] = [];
  for (let i = 0; i < 10; i++) {
    cancelled.push(queue.dequeue(controller.token), queue.dequeue(controller.token));
    kept.push(queue.dequeue());
  }
  controller.cancel();
  const results = await Promise.allSettled(cancelled);
  assert(results.every((r) => r.status === "rejected"));
  for (let i = 0; i < 10; i++) {
    queue.enqueue(i);
  }
  assertEquals(await Promise.all(kept), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

const expiredTimeouts: Record<string, () => TimeoutInput> = {
  "0": () => 0,
  "-0": () => -0,
  "a negative number": () => -1,
  "a past date": () => new Date(Date.now() - 1000),
  "an expired deadline": () => Deadline.EXPIRED,
};

for (const [name, timeout] of Object.entries(expiredTimeouts)) {
  Deno.test(`a timeout token is cancelled from the start: ${name}`, () => {
    const token = Cancellable.timeout(timeout());
    assert(token.isCancelled);
    assertEquals(token.state, "cancelled");
    assert(token.reason instanceof CancellationError);
    token[Symbol.dispose]();
  });

  Deno.test(`cancelAfter cancels at once: ${name}`, async () => {
    for (const parent of [undefined, Cancellable.create().token]) {
      const controller = Cancellable.from(parent);
      const reason = new Error("why");
      const done = controller.cancelAfter(timeout(), reason);
      assert(controller.token.isCancelled);
      assertStrictEquals(controller.token.reason?.cause, reason);
      await done;
    }
  });

  Deno.test(`callables do not run with an expired timeout: ${name}`, async () => {
    let ran = false;
    const callable = () => {
      ran = true;
    };
    await assertRejects(() => Cancellable.invoke(callable, timeout()), CancellationError);
    await assertRejects(() => jobPool().submit(callable, timeout()), CancellationError);
    assert(!ran);
  });

  Deno.test(`waits only succeed if they need not wait: ${name}`, async () => {
    const sem = semaphore(1);
    await sem.wait(timeout());
    assertEquals(sem.permits(), 0);
    await assertRejects(() => sem.wait(timeout()), CancellationError);
    assertEquals(sem.waiters(), 0);
    sem.release();
    assertEquals(sem.permits(), 1);

    const lock = mutex();
    await lock.wait(timeout());
    assert(lock.isLocked);
    await assertRejects(() => lock.wait(timeout()), CancellationError);

    await signal(true).wait(timeout());
    await assertRejects(() => signal().wait(timeout()), CancellationError);

    await waitGroup().wait(timeout());
    await assertRejects(() => waitGroup(1).wait(timeout()), CancellationError);
  });
}

Deno.test("Cancellable.invoke does not run the callable when already cancelled", async () => {
  let ran = false;
  await assertRejects(
    () => Cancellable.invoke(() => { ran = true; }, Cancellable.cancelled()),
    CancellationError,
  );
  assert(!ran);
});

Deno.test("Infinity and no timeout never expire", async () => {
  for (const timeout of [undefined, Infinity]) {
    const sig = signal();
    const waiting = sig.wait(timeout);
    await tick(5);
    sig.notify();
    await waiting;
    assertEquals(await Cancellable.invoke(() => 1, timeout), 1);
    assertEquals(await jobPool().submit(() => 1, timeout), 1);
  }
});

Deno.test("a timeout that is not a number is an error", async () => {
  for (const timeout of [NaN, new Date(NaN)]) {
    assertThrows(() => Cancellable.timeout(timeout), TypeError, "Invalid timeout");
    assertThrows(() => signal().wait(timeout), TypeError, "Invalid timeout");
    let ran = false;
    await assertRejects(
      () => Cancellable.invoke(() => { ran = true; }, timeout),
      TypeError,
      "Invalid timeout",
    );
    assert(!ran);
  }
});
