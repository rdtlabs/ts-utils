import { delay, delayWithDeadline } from "./delay.ts";
import { assert, assertRejects } from "@std/assert";
import { CancellationError } from "../cancellation/CancellationError.ts";
import { Cancellable } from "../cancellation/Cancellable.ts";
import { DisposedError } from "../DisposedError.ts";
import { Deadline, DeadlineExceededError } from "../deadline.ts";

Deno.test("delay test", async () => {
  const promise = delay(0);
  await promise;
});

Deno.test("delay cancel test", async () => {
  const promise = delay(10, Cancellable.timeout(5));
  await assertRejects(() => promise, CancellationError);
});

Deno.test("delay dispose test", async () => {
  const promise = delay(10);
  promise[Symbol.dispose]();
  await assertRejects(() => promise, DisposedError);
});

async function elapsed(fn: () => Promise<unknown>): Promise<number> {
  const start = performance.now();
  await fn();
  return performance.now() - start;
}

Deno.test("delayWithDeadline does not wait for a later deadline", async () => {
  for (const deadline of [2000, Deadline.after(2000), new Date(Date.now() + 2000)]) {
    assert(await elapsed(() => delayWithDeadline(5, deadline)) < 1000);
  }
});

Deno.test("delayWithDeadline rejects at once when the deadline comes first", async () => {
  for (const deadline of [1000, 0, -1, Deadline.after(1000), Deadline.EXPIRED, new Date(0)]) {
    const time = await elapsed(() =>
      assertRejects(() => delayWithDeadline(2000, deadline), DeadlineExceededError)
    );
    assert(time < 500);
  }
  await assertRejects(() => delayWithDeadline(0, 0), DeadlineExceededError);
});

Deno.test("delayWithDeadline without a deadline only delays", async () => {
  await delayWithDeadline(5);
  await delayWithDeadline(5, Infinity);
  const forever = delayWithDeadline(Infinity, Infinity);
  forever[Symbol.dispose]();
  await assertRejects(() => forever, DisposedError);
});

Deno.test("delayWithDeadline can be cancelled and disposed", async () => {
  await assertRejects(() => delayWithDeadline(1000, 2000, Cancellable.timeout(5)), CancellationError);
  const promise = delayWithDeadline(1000, 2000);
  promise[Symbol.dispose]();
  await assertRejects(() => promise, DisposedError);
});
