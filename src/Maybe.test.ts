import { Maybe } from "./Maybe.ts";
import {
  assert,
  assertEquals,
  assertFalse,
  assertStrictEquals,
  assertThrows,
} from "@std/assert";

Deno.test("maybe of value test", () => {
  const m = Maybe.of(42);
  assertEquals(m.value, 42);
  assertFalse(m.isNil);
});

Deno.test("maybe of falsy value test", () => {
  assertFalse(Maybe.of(0).isNil);
  assertFalse(Maybe.of("").isNil);
  assertFalse(Maybe.of(false).isNil);
  assertEquals(Maybe.of(0).value, 0);
  assertEquals(Maybe.of("").value, "");
  assertEquals(Maybe.of(false).value, false);
});

Deno.test("maybe of null test", () => {
  const m = Maybe.of<number>(null as unknown as number);
  assertEquals(m.value, null as unknown as undefined);
  assert(m.isNil);
});

Deno.test("maybe of undefined test", () => {
  const m = Maybe.of<number>();
  assertEquals(m.value, undefined);
  assert(m.isNil);
});

Deno.test("maybe elseThrow test", () => {
  assertEquals(Maybe.of(1).elseThrow(() => new Error("boom")), 1);
  assertThrows(
    () => Maybe.of<number>().elseThrow(() => new Error("boom")),
    Error,
    "boom",
  );
});

Deno.test("maybe else test", () => {
  assertEquals(Maybe.of(1).else(2), 1);
  assertEquals(Maybe.of<number>().else(2), 2);
});

Deno.test("maybe elseGet test", () => {
  let called = false;
  const value = Maybe.of(1).elseGet(() => {
    called = true;
    return 2;
  });
  assertEquals(value, 1);
  assertFalse(called);

  assertEquals(Maybe.of<number>().elseGet(() => 2), 2);
});

Deno.test("maybe or test", () => {
  let called = false;
  const m = Maybe.of(1).or(() => {
    called = true;
    return Maybe.of(2);
  });
  assertEquals(m.value, 1);
  assertFalse(called);

  const alt = Maybe.of<number>().or(() => Maybe.of(2));
  assertEquals(alt.value, 2);
});

Deno.test("maybe map test", () => {
  const m = Maybe.of(2).map((v) => v * 10);
  assertEquals(m.value, 20);

  const nil = Maybe.of(2).map(() => null as unknown as number);
  assert(nil.isNil);
});

Deno.test("maybe map on nil test", () => {
  let called = false;
  const m = Maybe.of<number>().map((v) => {
    called = true;
    return v * 10;
  });
  assert(m.isNil);
  assertFalse(called);
});

Deno.test("maybe flatMap test", () => {
  const m = Maybe.of(2).flatMap((v) => Maybe.of(v * 10));
  assertEquals(m.value, 20);

  const nil = Maybe.of(2).flatMap(() => Maybe.of<number>());
  assert(nil.isNil);
});

Deno.test("maybe flatMap on nil test", () => {
  let called = false;
  const m = Maybe.of<number>().flatMap((v) => {
    called = true;
    return Maybe.of(v * 10);
  });
  assert(m.isNil);
  assertFalse(called);
});

Deno.test("maybe filter test", () => {
  const m = Maybe.of(2);
  assertStrictEquals(m.filter((v) => v === 2), m);
  assert(m.filter((v) => v === 3).isNil);
});

Deno.test("maybe filter on nil test", () => {
  let called = false;
  const m = Maybe.of<number>().filter(() => {
    called = true;
    return true;
  });
  assert(m.isNil);
  assertFalse(called);
});

Deno.test("maybe get test", () => {
  const result = Maybe.of(1).get();
  assert(result.ok);
  assertEquals(result.value, 1);

  const nilResult = Maybe.of<number>().get();
  assertFalse(nilResult.ok);
  assertEquals(nilResult.value, undefined);
});

Deno.test("maybe iterator test", () => {
  assertEquals([...Maybe.of(1)], [1]);
  assertEquals([...Maybe.of<number>()], []);
});

Deno.test("maybe iterator yields once test", () => {
  const it = Maybe.of(1)[Symbol.iterator]();
  assertEquals(it.next(), { value: 1 } as IteratorResult<number>);
  assertEquals(it.next(), { done: true, value: undefined });
  assertEquals(it.next(), { done: true, value: undefined });
});

Deno.test("maybe chaining test", () => {
  const value = Maybe.of(5)
    .map((v) => v * 2)
    .filter((v) => v > 5)
    .flatMap((v) => Maybe.of(`${v}`))
    .else("none");

  assertEquals(value, "10");

  const none = Maybe.of(5)
    .map((v) => v * 2)
    .filter((v) => v > 100)
    .flatMap((v) => Maybe.of(`${v}`))
    .else("none");

  assertEquals(none, "none");
});

Deno.test("maybe frozen test", () => {
  assert(Object.isFrozen(Maybe.of(1)));
  assert(Object.isFrozen(Maybe.of()));
  assert(Object.isFrozen(Maybe));
});

Deno.test("maybe ofAsync value test", async () => {
  const m = await Maybe.ofAsync(1);
  assertEquals(m.value, 1);
  assertFalse(m.isNil);
});

Deno.test("maybe ofAsync promise test", async () => {
  const m = await Maybe.ofAsync(Promise.resolve(1));
  assertEquals(m.value, 1);
  assertFalse(m.isNil);
});

Deno.test("maybe ofAsync nil test", async () => {
  assert((await Maybe.ofAsync()).isNil);
  assert((await Maybe.ofAsync(Promise.resolve(undefined))).isNil);
  assert(
    (await Maybe.ofAsync<number>(
      Promise.resolve(null as unknown as number),
    )).isNil,
  );
});
