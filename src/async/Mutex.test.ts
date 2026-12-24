
import { assert, assertFalse, assertRejects } from "@std/assert";
import { Cancellable, CancellationError } from "../cancellation/index.ts";
import { mutex } from "./Mutex.ts";
import { WaitGroup } from "./WaitGroup.ts";
import { delay } from "./delay.ts";
import { Signal } from "./index.ts";

Deno.test("Mutex tryLock/unlock test", () => {
  const m = mutex();
  assert(m.tryLock());
  assertFalse(m.tryLock());
  assert(m.isLocked);
  m.unlock();
  assertFalse(m.isLocked);
});

Deno.test("Mutex lock/unlock test", async () => {
  const sig = new Signal();
  const wg = new WaitGroup(5);
  const m = mutex();

  delay(10).then(() => {
    for (let i = 0; i < 5; i++) {
      m.lock().then(async () => {
        await sig.wait();
        m.unlock();
        wg.done();
      });
    }
  });

  sig.notify();

  await wg.wait();
});

Deno.test("Mutex wait/unlock test", async () => {
  const sig = new Signal();
  const wg = new WaitGroup(5);
  const m = mutex();

  delay(10).then(() => {
    for (let i = 0; i < 5; i++) {
      m.wait().then(async () => {
        await sig.wait();
        m.unlock();
        wg.done();
      });
    }
  });

  sig.notify();

  await wg.wait();
});


Deno.test("Mutex stays usable when cancel and unlock share a tick", async () => {
  const m = mutex();
  await m.lock();
  const cancellation = Cancellable.create();
  const waiting = m.lock(cancellation.token);

  cancellation.cancel();
  m.unlock();

  await assertRejects(() => waiting, CancellationError);
  assertFalse(m.isLocked);
  assert(m.tryLock());
});


Deno.test("Mutex wait accepts a timeout", async () => {
  const m = mutex();
  await m.wait(1000);
  let error: unknown;
  await m.wait(5).catch((e) => error = e);
  assert(error instanceof CancellationError);
  m.unlock();
  assert(m.tryLock());
});
