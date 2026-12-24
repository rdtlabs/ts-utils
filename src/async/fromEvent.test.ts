import { assertEquals, assertThrows } from "@std/assert";
import { Flowable } from "./flowable/Flowable.ts";
import { fromEvent } from "./fromEvent.ts";
import { Cancellable } from "../cancellation/index.ts";
import { WaitGroup } from "./WaitGroup.ts";

Deno.test("fromEvent cancellation test", async () => {
  queueMicrotask(() => {
    globalThis.dispatchEvent(new CountingEvent(0));
    globalThis.dispatchEvent(new CountingEvent(1));
    globalThis.dispatchEvent(new CountingEvent(2));
    globalThis.dispatchEvent(new CountingEvent(3));
  });

  const cancellation = Cancellable.create();
  let counter = 0;
  for await (
    const ev of fromEvent<CountingEvent>("CountingEvent",
      {
        bufferSize: 4,
        bufferStrategy: "fixed",
        cancellationToken: cancellation.token,
      }
    )
  ) {
    assertEquals(ev.count, counter++);
    if (counter === 3) {
      cancellation.cancel();
    }
  }

  assertEquals(3, counter);
});

Deno.test("fromEvent latest test", async () => {
  const it = fromEvent<CountingEvent>("CountingEvent"); //[Symbol.asyncIterator]();

  const wg = new WaitGroup(1);
  queueMicrotask(() => {
    globalThis.dispatchEvent(new CountingEvent(0));
    globalThis.dispatchEvent(new CountingEvent(1));
    globalThis.dispatchEvent(new CountingEvent(2));
    globalThis.dispatchEvent(new CountingEvent(3));
    wg.done();
  });

  await wg.wait();

  for await (const ev of it) {
    assertEquals(ev.count, 3);
    break;
  }
});

export class CountingEvent extends Event {
  constructor(public readonly count: number) {
    super("CountingEvent");
  }
}
Deno.test("fromEvent leaves the caller's options unchanged", () => {
  const options = Object.freeze({
    bufferSize: 4,
    bufferStrategy: "fixed" as const,
    cancellationToken: Cancellable.create().token,
    passive: true,
  });
  const before = { ...options };
  fromEvent<CountingEvent>("CountingEvent", options)[Symbol.dispose]();
  assertEquals(Object.keys(options), Object.keys(before));
});

Deno.test("fromEvent with once completes after the event", async () => {
  const it = fromEvent<CountingEvent>("CountingEvent", { once: true });
  globalThis.dispatchEvent(new CountingEvent(7));
  globalThis.dispatchEvent(new CountingEvent(8));
  const events = await Array.fromAsync(it);
  assertEquals(events.map((e) => e.count), [7]);
});

Deno.test("fromEvent listens on a given target only", async () => {
  const target = new EventTarget();
  const it = fromEvent<CountingEvent>(target, "CountingEvent", {
    bufferSize: 4,
    bufferStrategy: "fixed",
  });
  globalThis.dispatchEvent(new CountingEvent(0));
  target.dispatchEvent(new CountingEvent(1));
  target.dispatchEvent(new CountingEvent(2));
  const seen: number[] = [];
  for await (const e of it) {
    seen.push(e.count);
    if (seen.length === 2) {
      break;
    }
  }
  assertEquals(seen, [1, 2]);
});

Deno.test("fromEvent removes its listener from the target", () => {
  const target = new EventTarget();
  let listeners = 0;
  const add = target.addEventListener.bind(target);
  const remove = target.removeEventListener.bind(target);
  // deno-lint-ignore no-explicit-any
  target.addEventListener = (...args: any) => (listeners++, (add as any)(...args));
  // deno-lint-ignore no-explicit-any
  target.removeEventListener = (...args: any) => (listeners--, (remove as any)(...args));

  const controller = Cancellable.create();
  fromEvent(target, "x", { cancellationToken: controller.token });
  assertEquals(listeners, 1);
  controller.cancel();
  assertEquals(listeners, 0);

  fromEvent(target, "x", true)[Symbol.dispose]();
  assertEquals(listeners, 0);
});

Deno.test("fromEvent rejects invalid targets", () => {
  for (const target of [null, undefined, {}, 1]) {
    assertThrows(() => fromEvent(target as unknown as EventTarget, "x"), TypeError);
  }
});

Deno.test("Flowable.fromEvent accepts a target", async () => {
  const target = new EventTarget();
  const flow = Flowable.fromEvent<CountingEvent>(target, "CountingEvent", { once: true });
  target.dispatchEvent(new CountingEvent(5));
  assertEquals(await flow.map((e) => e.count).toArray(), [5]);
});
