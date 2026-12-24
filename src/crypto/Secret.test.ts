import { assertEquals, assertNotEquals, assertRejects, assertThrows } from "@std/assert";
import { encryptOnce } from "./encryptOnce.ts";
import { decryptOnce } from "./decryptOnce.ts";
import { DecryptionError, EncryptionError } from "./types.ts";
import { DisposedError } from "../DisposedError.ts";
import { Secret } from './Secret.ts';

Deno.test("Secret encrypt/decrypt", async () => {
  const key = Secret.generateKey();
  const secret = Secret.of(key);
  const encrypted = await secret.encrypt("Hello, World!");
  const clearBuf = await secret.decrypt(encrypted);

  const decrypted = new TextDecoder().decode(clearBuf);

  assertEquals(decrypted, "Hello, World!");
});

Deno.test("Secret encrypt/decryptAsString", async () => {
  const key = Secret.generateKey();
  const secret = Secret.of(key);
  const encrypted = await secret.encrypt("Hello, World!");
  const decrypted = await secret.decryptAsString(encrypted);

  assertEquals(decrypted, "Hello, World!");
});

Deno.test("Secret encrypt/decryptAsObect", async () => {
  const key = Secret.generateKey();
  const secret = Secret.of(key);
  const obj = {
    message: "Hello, World!",
    date: new Date().getTime(),
  };

  const encrypted = await secret.encrypt(obj);

  const decrypted = await secret.decryptAs<{ message: string, date: number; }>(encrypted);

  assertEquals(decrypted.message, obj.message);
  assertEquals(decrypted.date, obj.date);
});

Deno.test("Secrets of the same key are independent", async () => {
  const key = Secret.generateKey();
  const secret1 = Secret.of(key);
  const secret2 = Secret.of(key);

  assertNotEquals(secret1.toString(), secret2.toString());

  const obj = {
    message: "Hello, World!",
    date: new Date().getTime(),
  };

  const encrypted = await secret1.encrypt(obj);

  // Disposing one, even twice, must not affect the other
  secret1.dispose();
  secret1.dispose();

  assertEquals(await secret2.decryptAs(encrypted), obj);
  assertEquals(await Secret.of(key).decryptAs(encrypted), obj);
});

Deno.test("Secret cannot be used after disposal", async () => {
  const secret = Secret.of("abc");
  const pending = secret.encrypt("text");
  secret[Symbol.dispose]();

  // What was already started completes
  const encrypted = await pending;
  assertEquals(await Secret.of("abc").decryptAsString(encrypted), "text");

  await assertRejects(() => secret.encrypt("text"), DisposedError);
  await assertRejects(() => secret.decrypt(encrypted), DisposedError);
  await assertRejects(() => secret.decryptAs(encrypted), DisposedError);
  await assertRejects(() => secret.decryptAsString(encrypted), DisposedError);
});

Deno.test("Secret rejects an empty key", async () => {
  assertThrows(() => Secret.of(""), TypeError);
  await assertRejects(() => encryptOnce("", { a: 1 }), Error);
});

Deno.test("Secret accepts a non-ASCII key", async () => {
  // nothing awaits this one: it must not cause an unhandled rejection
  Secret.of("é".repeat(8));

  const encrypted = await Secret.of("пароль").encrypt("x");
  assertEquals(await Secret.of("пароль").decryptAsString(encrypted), "x");

  const once = await encryptOnce("é".repeat(8), { a: 1 });
  assertEquals(await decryptOnce("é".repeat(8), once), { a: 1 });
});

Deno.test("Secret reports every failure with its own error types", async () => {
  const encrypted = await Secret.of("right").encrypt("{}");
  const wrong = Secret.of("wrong");
  await assertRejects(() => wrong.decrypt(encrypted), DecryptionError);
  await assertRejects(() => wrong.decryptAs(encrypted), DecryptionError);
  await assertRejects(() => wrong.decryptAsString(encrypted), DecryptionError);

  const circular: Record<string, unknown> = {};
  circular.self = circular;
  await assertRejects(() => wrong.encrypt(circular), EncryptionError);
});

Deno.test("Secret keeps a leading byte order mark in text only", async () => {
  const secret = Secret.of("abc");
  const text = await secret.encrypt("\uFEFFtext");
  assertEquals(await secret.decryptAsString(text), "\uFEFFtext");

  // JSON.parse rejects the mark, so it is still dropped there
  const json = await secret.encrypt('\uFEFF{"a":1}');
  assertEquals(await secret.decryptAs(json), { a: 1 });
  assertEquals(await decryptOnce("abc", json), { a: 1 });
});

Deno.test("Secret encrypts the data as it was when called", async () => {
  const secret = Secret.of("abc");
  const bytes = new Uint8Array([1, 2, 3]);
  const pending = secret.encrypt(bytes);
  bytes.fill(0);
  assertEquals(
    new Uint8Array(await secret.decrypt(await pending)),
    new Uint8Array([1, 2, 3]),
  );
});

Deno.test("Secret.generateKey picks every character equally often", () => {
  const { getRandomValues } = crypto;
  // Generates a key from the same random byte everywhere, and from 61 ("9") if it has to draw again
  const generateFrom = (byte: number) => {
    let calls = 0;
    crypto.getRandomValues =
      ((bytes: Uint8Array) => bytes.fill(calls++ === 0 ? byte : 61)) as typeof getRandomValues;
    try {
      return Secret.generateKey();
    } finally {
      crypto.getRandomValues = getRandomValues;
    }
  };

  const counts: Record<string, number> = {};
  for (let byte = 0; byte < 248; byte++) {
    const key = generateFrom(byte);
    assertEquals(key, key[0].repeat(32));
    counts[key[0]] = (counts[key[0]] ?? 0) + 1;
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  assertEquals(counts, Object.fromEntries([...alphabet].map((char) => [char, 4])));

  // 256 is not a multiple of 62, so the last 8 values must be drawn again
  for (let byte = 248; byte < 256; byte++) {
    assertEquals(generateFrom(byte), "9".repeat(32));
  }
});
