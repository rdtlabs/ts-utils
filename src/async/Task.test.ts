import { assert, assertEquals } from "@std/assert";
import { Task } from "./Task.ts";

Deno.test("Task test", async () => {
  assertEquals(10, await Task.run(async () => {
    return 10;
  }));
});

Deno.test("Task test after", async () => {
  const currentTime = Date.now();
  assertEquals("done", await Task.runAfter(async () => {
    const delta = Date.now() - currentTime;
    // no upper limit, a busy machine may run the timer late; both clocks round
    assert(delta >= 9, `ran after ${delta}ms`);
    return "done";
  }, 10));
});
