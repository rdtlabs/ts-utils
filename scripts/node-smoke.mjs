// Imports every public entry in Node and exercises timeouts, which the Deno
// test suite cannot check for Node. Needs a Node version that strips types by
// default (22.18+). Run: node scripts/node-smoke.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
const config = JSON.parse(
  readFileSync(new URL("deno.jsonc", root), "utf8")
    .replace(/(^|\s)\/\/.*$/gm, ""),
);

const load = (entry) => import(new URL(config.exports[entry], root));

for (const entry of Object.keys(config.exports)) {
  test(`imports ${entry}`, async () => {
    assert.ok(Object.keys(await load(entry)).length > 0);
  });
}

test("timeout token cancels when it expires", async () => {
  const { Cancellable } = await load("./cancellation");
  const token = Cancellable.timeout(10);
  assert.equal(token.isCancelled, false);
  await new Promise((resolve) => token.register(resolve));
  assert.equal(token.isCancelled, true);
});

test("timeout token can be disposed", async () => {
  const { Cancellable } = await load("./cancellation");
  const token = Cancellable.timeout(60_000);
  token[Symbol.dispose]();
  assert.equal(token.isCancelled, true);
});

test("numeric timeout cancels a pending operation", async () => {
  const { Cancellable, CancellationError } = await load("./cancellation");
  await assert.rejects(
    Cancellable.invoke(() => new Promise(() => {}), 10),
    CancellationError,
  );
});

test("fromEvent listens on a target", async () => {
  const { fromEvent } = await load("./async");
  const target = new EventTarget();
  const events = fromEvent(target, "ping", { once: true });
  target.dispatchEvent(new Event("ping"));
  const seen = [];
  for await (const event of events) {
    seen.push(event.type);
  }
  assert.deepEqual(seen, ["ping"]);
});

test("fromEvent asks for a target where there is no global one", async () => {
  const { fromEvent } = await load("./async");
  assert.throws(() => fromEvent("ping"), /pass a target/);
});

test("crypto round trip", async () => {
  const { Secret, decryptOnce, encryptOnce } = await load("./crypto");
  const secret = Secret.of("pässword");
  const message = await secret.encrypt("text");
  assert.equal(message.iv.byteLength, 12);
  assert.equal(await secret.decryptAsString(message), "text");
  assert.deepEqual(
    await decryptOnce("abc", await encryptOnce("abc", { a: 1 })),
    { a: 1 },
  );
});

test("crypto decrypts the old format", async () => {
  const { Secret } = await load("./crypto");
  const { base64 } = await load("./encoding");
  assert.equal(
    await Secret.of("abc").decryptAsString({
      iv: base64.toArrayBuffer("8bN53Z5Y8PM3e1nfQ8Xhkg=="),
      data: base64.toArrayBuffer("cXa3z8dPPPKMLFDfF1QtJU8Q4/gXHVxtSQ=="),
    }),
    "short key",
  );
});
