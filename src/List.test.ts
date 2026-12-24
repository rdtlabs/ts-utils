import { assert, assertThrows, assertEquals } from "@std/assert";
import { List } from "./List.ts";
import { Deferred, deferred } from "./async/Deferred.ts";

Deno.test("List groupBy function test", () => {
  const list = new List(1, 2, 3, 4, 5);
  const groups = list.groupBy((value: any) => {
    return value % 2 === 0 ? "even" : "odd";
  });
  assert(groups instanceof Map);
  assert(groups.size === 2);
  assert(groups.get("even")!.length === 2);
  assert(groups.get("odd")!.length === 3);
});

Deno.test("List groupBy key test", () => {
  const list = List.of(
    { name: "Alice", age: 29, gender: "female" },
    { name: "Ashton", age: 31, gender: "nonbinary" },
    { name: "Christopher", age: 37, gender: "male" },
    { name: "Madison", age: 41, gender: "female" },
    { name: "Rosemary", age: 71, gender: "female" }
  );

  const groups = list.groupBy("gender");
  assert(groups instanceof Map);
  assert(groups.size === 3);
  assert(groups.get("female")!.length === 3);
  assert(groups.get("male")!.length === 1);
  assert(groups.get("nonbinary")!.length === 1);
});

Deno.test("List instanceOf test", () => {
  const list = new List(1, 2, 3, 4, 5);
  assert(list instanceof List);
});

Deno.test("List readonly write error test", () => {
  const list = List.readonly(1, 2, 3, 4, 5);
  assertThrows(() => {
    (list as any).push(6);
  });
  assert(list instanceof List);
});

Deno.test("List readonly groupBy function test", () => {
  const list = List.readonly(1, 2, 3, 4, 5);
  const groups = list.groupBy((value: any) => {
    return value % 2 === 0 ? "even" : "odd";
  });
  assert(groups instanceof Map);
  assert(groups.size === 2);
  assert(groups.get("even")!.length === 2);
  assert(groups.get("odd")!.length === 3);
});

Deno.test("List readonly groupBy key test", () => {
  const list = List.readonly(
    { name: "Alice", age: 29, gender: "female" },
    { name: "Ashton", age: 31, gender: "nonbinary" },
    { name: "Christopher", age: 37, gender: "male" },
    { name: "Madison", age: 41, gender: "female" },
    { name: "Rosemary", age: 71, gender: "female" }
  );

  const groups = list.groupBy("gender");
  assert(groups instanceof Map);
  assert(groups.size === 3);
  assert(groups.get("female")!.length === 3);
  assert(groups.get("male")!.length === 1);
  assert(groups.get("nonbinary")!.length === 1);
});

Deno.test("List distinct test", () => {
  const list = List.of(1, 2, 3, 4, 5, 1, 2, 3, 4, 5);

  const uniqueList = list.distinct();
  assert(uniqueList.length === 5);
  assertEquals(uniqueList[0], 1);
  assertEquals(uniqueList[1], 2);
  assertEquals(uniqueList[2], 3);
  assertEquals(uniqueList[3], 4);
  assertEquals(uniqueList[4], 5);
});

Deno.test("List from test", () => {
  const list = List.from(new Array(1, 2, 3, 4, 5));
  assert(list.length === 5);
  assertEquals(list[0], 1);
  assertEquals(list[1], 2);
  assertEquals(list[2], 3);
  assertEquals(list[3], 4);
  assertEquals(list[4], 5);
});

Deno.test("List fromAsync test", async () => {
  const defs = new List<Deferred<number>>();
  const list = new List<Promise<number>>();
  for (let i = 1; i <= 5; i++) {
    const def = deferred<number>();
    defs.push(def);
    list.push(def.promise);
  }

  queueMicrotask(() => {
    for (let i = 1; i <= 5; i++) {
      defs[i - 1].resolve(i);
    }
  });

  const asyncList = await List.fromAsync(list);

  assert(asyncList.length === 5);
  assertEquals(asyncList[0], 1);
  assertEquals(asyncList[1], 2);
  assertEquals(asyncList[2], 3);
  assertEquals(asyncList[3], 4);
  assertEquals(asyncList[4], 5);
});

Deno.test("List operations with an empty result return an empty list", () => {
  for (
    const result of [
      List.of(1, 2).filter(() => false),
      new List<number>().map((v) => v),
      List.of(1, 2).flatMap(() => []),
      new List<number[]>().flat(),
      List.of(1, 2).slice(2),
      List.of(1, 2).splice(0, 0),
      new List<number>().concat([]),
    ]
  ) {
    assert(result instanceof List);
    assertEquals([...result], []);
  }
  assertEquals([...new List(3)], [3]);
});

Deno.test("List splice without a delete count removes the rest", () => {
  const list = List.of(1, 2, 3);
  const removed = list.splice(1);
  assert(removed instanceof List);
  assertEquals([...removed], [2, 3]);
  assertEquals([...list], [1]);
});

Deno.test("List splice inserts items", () => {
  const list = List.of(1, 2, 3);
  assertEquals([...list.splice(1, 1, 8, 9)], [2]);
  assertEquals([...list], [1, 8, 9, 3]);
});

Deno.test("List subclasses are preserved by array methods", () => {
  class SubList<T> extends List<T> {}
  assert(new SubList(1, 2).filter(() => false) instanceof SubList);
});
