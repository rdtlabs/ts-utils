import { assert, assertEquals, assertThrows } from "@std/assert";
import { Buffer } from "./Buffer.ts";
import { RingBuffer } from "./RingBuffer.ts";
import { BufferFullError } from "./BufferFullError.ts";
import type { BufferLike, BufferStrategy, BufferStrategySelector } from "./BufferLike.ts";
import { DisposedError } from "../DisposedError.ts";
import { asyncQueue } from "../async/queue/asyncQueue.ts";
import { QueueFullError } from "../async/queue/errors.ts";

type Item = number | undefined;
type Strategy = BufferStrategy | BufferStrategySelector<Item>;

/** Small seeded generator (mulberry32), so that a failure can be repeated. */
function seededRandom(seed: number): (max: number) => number {
  return (max) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % max;
  };
}

const bySelector: BufferStrategySelector<Item> = (value) =>
  (["drop", "latest", "fixed"] as const)[(value ?? 0) % 3];

const strategies: Record<string, Strategy> = {
  fixed: "fixed",
  drop: "drop",
  latest: "latest",
  selector: bySelector,
};

const buffers: Record<string, new (capacity: number, strategy: Strategy) => BufferLike<Item>> = {
  Buffer,
  RingBuffer,
};

/** Applies random operations to a buffer and to a plain array, and compares them. */
function compareWithModel(
  buffer: BufferLike<Item>,
  capacity: number,
  strategy: Strategy,
  random: (max: number) => number,
  steps: number,
) {
  let model: Item[] = [];
  let next = 0;
  // the odds of writing change, so that the buffer both fills up and drains
  let writeOdds = 50;

  for (let step = 0; step < steps; step++) {
    if (step % 50 === 0) {
      writeOdds = 20 + random(70);
    }

    const action = random(1000);
    if (action < 5) {
      buffer.clear();
      model = [];
    } else if (action < 10) {
      const count = random(model.length + 1);
      const read: Item[] = [];
      for (const value of buffer) {
        read.push(value);
        if (read.length >= count) break;
      }
      assertEquals(read, model.splice(0, Math.max(count, 1)));
    } else if (random(100) < writeOdds) {
      const value = random(20) === 0 ? undefined : next++;
      const onFull = typeof strategy === "function" ? strategy(value) : strategy;
      if (model.length < capacity) {
        buffer.write(value);
        model.push(value);
      } else if (onFull === "fixed") {
        assertThrows(() => buffer.write(value), BufferFullError);
      } else {
        buffer.write(value);
        if (onFull === "latest") {
          model.shift();
          model.push(value);
        }
      }
    } else {
      assertEquals(buffer.read(), model.shift());
    }

    assertEquals(buffer.size, model.length);
    assertEquals(buffer.isEmpty, model.length === 0);
    assertEquals(buffer.isFull, model.length === capacity);
    assertEquals(buffer.peek(), model[0]);
  }

  return model;
}

for (const [type, BufferType] of Object.entries(buffers)) {
  for (const [name, strategy] of Object.entries(strategies)) {
    Deno.test(`${type} behaves like a plain list: ${name}`, () => {
      for (const capacity of [1, 2, 3, 7, 8, 9, 16, 33, 1024]) {
        for (let seed = 0; seed < 5; seed++) {
          const buffer = new BufferType(capacity, strategy);
          const model = compareWithModel(buffer, capacity, strategy, seededRandom(seed), 1500);
          assertEquals([...buffer], model);
          assert(buffer.isEmpty);
        }
      }
    });
  }

  Deno.test(`${type} is empty and rejects writes once disposed`, () => {
    for (const count of [0, 3, 5]) {
      const buffer = new BufferType(5, "latest");
      for (let i = 0; i < 7; i++) buffer.write(-1);
      buffer.clear();
      for (let i = 0; i < count; i++) buffer.write(i);

      const items = buffer[Symbol.iterator]();
      assertEquals(items.next().value, count > 0 ? 0 : undefined);
      buffer[Symbol.dispose]();
      buffer[Symbol.dispose]();

      assertEquals(items.next(), { done: true, value: undefined });
      assertEquals([buffer.size, buffer.isEmpty, buffer.isFull], [0, true, false]);
      assertEquals([buffer.read(), buffer.peek()], [undefined, undefined]);
      assertThrows(() => buffer.write(1), DisposedError);
      assertThrows(() => [...buffer], DisposedError);
    }
  });

  Deno.test(`${type} rejects invalid arguments`, () => {
    for (const capacity of [0, -1, NaN, 1.5]) {
      assertThrows(() => new BufferType(capacity, "fixed"));
    }
    assertThrows(() => new BufferType(1, "other" as BufferStrategy), TypeError);
    const buffer = new BufferType(1, () => "other" as BufferStrategy);
    buffer.write(1);
    assertThrows(() => buffer.write(2), Error, "Invalid strategy");
    assertEquals([...buffer], [1]);
  });
}

Deno.test("Buffer without a capacity behaves like a plain list", () => {
  for (let seed = 0; seed < 5; seed++) {
    const buffer = new Buffer<Item>();
    const random = seededRandom(seed);
    for (let i = 0; i < 3000; i++) buffer.write(i);
    for (let i = 0; i < 3000; i++) assertEquals(buffer.read(), i);
    const model = compareWithModel(buffer, Infinity, "fixed", random, 20_000);
    assertEquals([...buffer], model);
  }
  assertThrows(() => new Buffer(Infinity, () => "drop"), TypeError);
});

Deno.test("RingBuffer keeps its size limit", () => {
  assertEquals(new RingBuffer(1024).capacity, 1024);
  for (const capacity of [1025, Infinity]) {
    assertThrows(() => new RingBuffer(capacity), Error, "less than or equal to 1024");
  }
});

for (const strategy of ["fixed", "drop", "latest"] as const) {
  Deno.test(`asyncQueue behaves like a plain list: ${strategy}`, () => {
    for (let seed = 0; seed < 5; seed++) {
      const random = seededRandom(seed);
      const queue = asyncQueue<number>({ bufferSize: 9, bufferStrategy: strategy });
      const model: number[] = [];
      for (let i = 0; i < 2000; i++) {
        if (random(100) < 55) {
          if (model.length < 9) {
            queue.enqueue(i);
            model.push(i);
          } else if (strategy === "fixed") {
            assertThrows(() => queue.enqueue(i), QueueFullError);
          } else {
            queue.enqueue(i);
            if (strategy === "latest") {
              model.shift();
              model.push(i);
            }
          }
        } else {
          const result = queue.tryDequeue();
          assertEquals(result.ok ? result.value : undefined, model.shift());
        }
        assertEquals(queue.size, model.length);
      }
    }
  });
}
