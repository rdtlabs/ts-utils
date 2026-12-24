import { assertEquals } from "@std/assert";
import { Schedulers } from "./scheduler.ts";

Deno.test("Schedulers.microtask does not pass itself as the receiver", () => {
  // Browsers throw "Illegal invocation" for any receiver but the global object.
  const original = globalThis.queueMicrotask;
  const receivers: unknown[] = [];
  globalThis.queueMicrotask = function (this: unknown, fn: () => void) {
    receivers.push(this);
    fn();
  };
  let calls = 0;
  try {
    Schedulers.microtask(() => calls++);
  } finally {
    globalThis.queueMicrotask = original;
  }
  assertEquals(receivers, [undefined]);
  assertEquals(calls, 1);
});
