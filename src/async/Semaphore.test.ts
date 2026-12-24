import { assert, assertEquals, assertFalse, assertRejects } from "@std/assert";
import { Cancellable, CancellationError } from "../cancellation/index.ts";
import { semaphore, Semaphore } from "./Semaphore.ts";
import { WaitGroup } from "./WaitGroup.ts";
import { delay } from "./delay.ts";
import { Signal } from "./index.ts";

Deno.test("Semaphore tryAcquire test", () => {
  const sema = new Semaphore(1);
  assert(sema.tryAcquire());
  assertFalse(sema.tryAcquire());
  assert(sema.permits() === 0);
  sema.release();
  assert(sema.permits() === 1);
});

Deno.test("Semaphore acquire test", async () => {
  const sig = new Signal();
  const wg = new WaitGroup(5);
  const sema = semaphore(2);

  delay(10).then(() => {
    for (let i = 0; i < 5; i++) {
      sema.acquire().then(async () => {
        await sig.wait();
        sema.release();
        wg.done();
      });
    }
  });

  sig.notify();

  await wg.wait();
});

Deno.test("Semaphore wait test", async () => {
  const sig = new Signal();
  const wg = new WaitGroup(5);
  const sema = semaphore(2);

  delay(10).then(() => {
    for (let i = 0; i < 5; i++) {
      sema.wait().then(async () => {
        await sig.wait();
        sema.release();
        wg.done();
      });
    }
  });

  sig.notify();

  await wg.wait();
});
Deno.test("Semaphore keeps the permit when cancel precedes release in one tick", async () => {
  const sema = semaphore(1);
  await sema.acquire();
  const cancellation = Cancellable.create();
  const waiting = sema.acquire(cancellation.token);

  cancellation.cancel();
  assertEquals(sema.waiters(), 0);
  sema.release();

  await assertRejects(() => waiting, CancellationError);
  assertEquals(sema.permits(), 1);
});

Deno.test("Semaphore waiter keeps its permit when release precedes cancel in one tick", async () => {
  const sema = semaphore(1);
  await sema.acquire();
  const cancellation = Cancellable.create();
  const waiting = sema.acquire(cancellation.token);

  sema.release();
  cancellation.cancel();

  await waiting;
  assertEquals(sema.permits(), 0);
  sema.release();
  assertEquals(sema.permits(), 1);
});
