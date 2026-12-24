import { assert, assertEquals, assertNotEquals, assertRejects, assertThrows } from "@std/assert";
import { encryptOnce } from "./encryptOnce.ts";
import { EncryptionError } from "./types.ts";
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

Deno.test("Secret caching", async () => {
  const key = Secret.generateKey();
  const secret1 = Secret.of(key);
  const secret2 = Secret.of(key);

  assert(secret1 === secret2);
  assertEquals(secret1.toString(), secret2.toString());

  const obj = {
    message: "Hello, World!",
    date: new Date().getTime(),
  };

  const encrypted = await secret1.encrypt(obj);

  const decrypted = await secret2.decryptAs<{ message: string, date: number; }>(encrypted);

  assertEquals(decrypted.message, obj.message);
  assertEquals(decrypted.date, obj.date);

  secret1.dispose();
  secret2.dispose();

  const secret3 = Secret.of(key);

  assert(secret1 !== secret3);
  assert(secret2 !== secret3);

  assertNotEquals(secret1.toString(), secret3.toString());
  assertNotEquals(secret2.toString(), secret3.toString());
});
Deno.test("Secret rejects an empty key", async () => {
  assertThrows(() => Secret.of(""), TypeError);
  await assertRejects(() => encryptOnce("", { a: 1 }), Error);
});

Deno.test("Secret reports a key that cannot be imported", async () => {
  // nothing awaits this one: it must not cause an unhandled rejection
  Secret.of("é".repeat(8));

  await assertRejects(() => Secret.of("пароль").encrypt("x"), EncryptionError);
  await assertRejects(() => encryptOnce("é".repeat(8), { a: 1 }), Error);
});
