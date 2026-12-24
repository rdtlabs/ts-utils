import { assert, assertEquals, assertRejects } from "@std/assert";
import { Cancellable } from "../cancellation/Cancellable.ts";
import { fromAsyncIterable } from "./fromAsyncIterable.ts";
import { AsyncQueue } from "./queue/types.ts";
import { cancellableIterable } from "../cancellation/cancellableIterable.ts";
import { cancellationTimeout } from "../cancellation/cancellationTimeout.ts";
import { fromObservable } from "./fromObservable.ts";
import { createObservable } from "./createObservable.ts";
import { WaitGroup } from "./WaitGroup.ts";
import { Subscriber } from "./_rx.types.ts";
import { Flowable } from "./flowable/Flowable.ts";

Deno.test("fromObservable test", async () => {
  const queue = new AsyncQueue<number>();
  queue.enqueue(1);
  queue.enqueue(2);
  queue.enqueue(3);
  queue.enqueue(4);
  queue.setReadOnly();

  let counter = 0;
  const observer = fromAsyncIterable(queue);
  for await (const value of fromObservable(observer)) {
    assertEquals(value, ++counter);
  }
});

Deno.test("fromObservable cancellation test", async () => {
  const queue = new AsyncQueue<number>();
  queue.enqueue(1);
  queue.enqueue(2);
  queue.enqueue(3);

  const observer = fromAsyncIterable(
    cancellableIterable(queue, cancellationTimeout(5))
  );

  let counter = 0;
  for await (const value of fromObservable(observer)) {
    assertEquals(value, ++counter);
  }
});

Deno.test("fromObservable buffer drop test", async () => {
  // deno-lint-ignore no-explicit-any
  let timerId: any;

  const start = new WaitGroup(1);
  const fn = (sub: Required<Subscriber<number>>) => {
    queueMicrotask(() => {
      sub.next(1);
      sub.next(2);
      sub.next(3);
    });
    timerId = setTimeout(() => {
      sub.next(4);
      sub.next(5);
      start.done();
      timerId = setTimeout(() => sub.complete(), 0);
    }, 0);
  };

  const observer = createObservable<number>(fn);

  const it = fromObservable(observer, {
    bufferSize: 3,
    bufferStrategy: "drop",
  });

  await start.wait();

  const arr = [];
  for await (const value of it) {
    arr.push(value);
  }
  assert(arr.length === 3);
  assert(arr[0] === 1);
  assert(arr[1] === 2);
  assert(arr[2] === 3);

  if (timerId) {
    clearTimeout(timerId);
  }
});

Deno.test("fromObservable buffer latest test", async () => {
  // deno-lint-ignore no-explicit-any
  let timerId: any;

  const start = new WaitGroup(1);
  const fn = (sub: Required<Subscriber<number>>) => {
    queueMicrotask(() => {
      sub.next(10);
      sub.next(9);
      sub.next(8);
    });

    timerId = setTimeout(() => {
      sub.next(7);
      sub.next(6);
      sub.next(5);
      start.done();
      timerId = setTimeout(() => sub.complete(), 0);
    }, 0);

  };
  const observer = createObservable<number>(fn);
  const it = fromObservable(observer, {
    bufferSize: 2,
    bufferStrategy: "latest",
  });

  await start.wait();

  const arr = [];
  for await (const value of it) {
    arr.push(value);
  }
  assert(arr.length === 2);
  assert(arr[0] === 6);
  assert(arr[1] === 5);

  if (timerId) {
    clearTimeout(timerId);
  }
});

Deno.test("fromObservable buffer error test", async () => {
  // deno-lint-ignore no-explicit-any
  let timerId: any;

  const start = new WaitGroup(1);
  const fn = (sub: Required<Subscriber<number>>) => {
    queueMicrotask(() => {
      sub.next(1);
      sub.next(2);
    });

    timerId = setTimeout(() => {
      sub.next(3);
      start.done();
      timerId = setTimeout(() => sub.complete(), 0);
    }, 0);
  };

  const observer = createObservable<number>(fn);
  const it = fromObservable(observer, {
    bufferSize: 2,
    bufferStrategy: "fixed",
  });

  await start.wait();

  let finished = false;
  await assertRejects(async () => {
    for await (const _ of it) {
      // no-op
    }
    finished = true;
  });

  assert(!finished);

  if (timerId) {
    clearTimeout(timerId);
  }
});
for (const error of [new Error("boom"), ""]) {
  Deno.test(`fromObservable gives a waiting reader the source error (${typeof error})`, async () => {
    let subscriber!: Subscriber<number>;
    const it = fromObservable<number>({
      subscribe: (s) => {
        subscriber = s as Subscriber<number>;
        return () => {};
      },
    })[Symbol.asyncIterator]();

    const outcome = it.next().then(
      () => "resolved",
      (e: unknown) => ({ rejectedWith: e }),
    );
    subscriber.error!(error as Error);

    assertEquals(await outcome, { rejectedWith: error });
    assertEquals(await it.return!(), { done: true, value: undefined });
  });
}

/** An observable driven by the test, which records how often it was released. */
function manualSource<T>(onSubscribe?: (s: Required<Subscriber<T>>) => void) {
  const source = {
    subscriber: undefined as unknown as Required<Subscriber<T>>,
    subscribed: 0,
    unsubscribed: 0,
    subscribe(s: Subscriber<T>) {
      source.subscribed++;
      source.subscriber = s as Required<Subscriber<T>>;
      onSubscribe?.(source.subscriber);
      return () => {
        source.unsubscribed++;
      };
    },
  };
  return source;
}

const emitThreeAndComplete = (s: Required<Subscriber<number>>) => {
  [1, 2, 3].forEach((n) => s.next(n));
  s.complete();
};

Deno.test("fromObservable delivers buffered items after a synchronous completion", async () => {
  const source = manualSource(emitThreeAndComplete);
  assertEquals(await Array.fromAsync(fromObservable(source)), [1, 2, 3]);
  assertEquals(source.unsubscribed, 1);
});

Deno.test("fromObservable delivers buffered items to a slow reader", async () => {
  const source = manualSource<number>();
  setTimeout(() => emitThreeAndComplete(source.subscriber), 0);
  const seen: number[] = [];
  for await (const value of fromObservable(source)) {
    seen.push(value);
    await new Promise((r) => setTimeout(r, 1));
  }
  assertEquals(seen, [1, 2, 3]);
  assertEquals(source.unsubscribed, 1);
});

Deno.test("fromObservable delivers buffered items before the source error", async () => {
  const error = new Error("boom");
  const source = manualSource<number>((s) => {
    s.next(1);
    s.error(error);
    s.next(2); // ignored
  });
  const it = fromObservable(source)[Symbol.asyncIterator]();
  assertEquals(await it.next(), { value: 1, done: false });
  assertEquals(await it.next().catch((e) => e), error);
  assertEquals(source.unsubscribed, 1);
});

Deno.test("fromObservable unsubscribes when cancelled while nobody is reading", () => {
  const source = manualSource<number>();
  const controller = Cancellable.create();
  fromObservable(source, { cancellationToken: controller.token });
  assertEquals(source.unsubscribed, 0);
  controller.cancel();
  assertEquals(source.unsubscribed, 1);
});

Deno.test("fromObservable does not subscribe when already cancelled", async () => {
  const source = manualSource<number>();
  const it = fromObservable(source, { cancellationToken: Cancellable.cancelled() });
  assertEquals(await Array.fromAsync(it), []);
  assertEquals(source.subscribed, 0);
});

Deno.test("fromObservable leaves no abort listener once iteration ends", async () => {
  const { token } = Cancellable.create();
  const signal = token.toAbortSignal();
  let count = 0;
  const add = signal.addEventListener.bind(signal);
  const remove = signal.removeEventListener.bind(signal);
  // deno-lint-ignore no-explicit-any
  signal.addEventListener = (...args: any) => (count++, (add as any)(...args));
  // deno-lint-ignore no-explicit-any
  signal.removeEventListener = (...args: any) => (count--, (remove as any)(...args));

  const source = manualSource<number>((s) => s.next(1));
  for await (const _ of fromObservable(source, { cancellationToken: token })) {
    assert(count > 0);
    break;
  }
  assertEquals(source.unsubscribed, 1);
  await new Promise((r) => setTimeout(r, 0));
  assertEquals(count, 0);
});

Deno.test("fromObservable can be disposed with items still buffered", async () => {
  const source = manualSource<number>((s) => s.next(1));
  const it = fromObservable(source);
  it[Symbol.dispose]();
  assertEquals(source.unsubscribed, 1);
  assertEquals(await Array.fromAsync(it), []);
});

Deno.test("fromObservable accepts a subscription object with unsubscribe()", async () => {
  const create = () => {
    const state = { unsubscribed: 0 };
    const source = {
      subscribe(sub: Subscriber<number>) {
        sub.next?.(1);
        sub.next?.(2);
        return {
          unsubscribe() {
            assert(this !== undefined); // called as a method
            state.unsubscribed++;
          },
        };
      },
    };
    return { state, source };
  };

  const left = create();
  for await (const value of fromObservable(left.source)) {
    assertEquals(value, 1);
    break;
  }
  assertEquals(left.state.unsubscribed, 1);

  const disposed = create();
  fromObservable(disposed.source)[Symbol.dispose]();
  assertEquals(disposed.state.unsubscribed, 1);

  const cancelled = create();
  const { token, cancel } = Cancellable.create();
  fromObservable(cancelled.source, { cancellationToken: token });
  cancel();
  assertEquals(cancelled.state.unsubscribed, 1);

  const flowed = create();
  for await (const value of Flowable.fromObservable(flowed.source).toIterable()) {
    assertEquals(value, 1);
    break;
  }
  assertEquals(flowed.state.unsubscribed, 1);
});

Deno.test("fromObservable unsubscribes from a subscription object that completed at once", async () => {
  let unsubscribed = 0;
  const items = fromObservable<number>({
    subscribe(sub) {
      sub.next?.(1);
      sub.complete?.();
      return { unsubscribe: () => { unsubscribed++; } };
    },
  });
  const seen = [];
  for await (const value of items) seen.push(value);
  assertEquals(seen, [1]);
  assertEquals(unsubscribed, 1);
});
