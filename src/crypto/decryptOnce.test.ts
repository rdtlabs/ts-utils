import { assert, assertEquals, assertRejects } from "@std/assert";
import { decryptOnce } from "./decryptOnce.ts";
import { base64 } from "../encoding/base64.ts";
import { encryptOnce } from "./encryptOnce.ts";
import { Secret } from "./Secret.ts";
import { DecryptionError, type EncryptedData } from "./types.ts";
import {
  TEST_CLEAR_DATA,
  TEST_ENCRYPTED_DATA,
  TEST_STRING_KEY,
  V1_MESSAGES,
  V2_MESSAGE,
} from "./_utils.test.ts";

function fromBase64(message: { iv: string; data: string }): EncryptedData {
  return {
    iv: base64.toArrayBuffer(message.iv),
    data: base64.toArrayBuffer(message.data),
  };
}

Deno.test("decryptOnce test", async () => {
  const enc = {
    data: base64.toArrayBuffer(TEST_ENCRYPTED_DATA.data),
    iv: base64.toArrayBuffer(TEST_ENCRYPTED_DATA.iv)
  };

  const clearText = await decryptOnce<typeof TEST_CLEAR_DATA>(
    TEST_STRING_KEY, enc
  );

  assertEquals(clearText.value, TEST_CLEAR_DATA.value);
});

for (const message of V1_MESSAGES) {
  Deno.test(`old format still decrypts: ${message.name}`, async () => {
    const clear = await Secret.of(message.key).decrypt(fromBase64(message));
    assertEquals(base64.fromArrayBuffer(clear), message.clear);

    if (message.name.startsWith("object")) {
      assertEquals(
        await decryptOnce(message.key, fromBase64(message)),
        { value: "é", list: [1, null, { a: true }] },
      );
    }
  });
}

Deno.test("old format keeps its weak keys", async () => {
  // Documented: only encrypting the data again removes this weakness
  const message = V1_MESSAGES.find((m) => m.key === "abcabc")!;
  assertEquals(
    await Secret.of("abc").decryptAsString(fromBase64(message)),
    "repeated key",
  );
});

Deno.test("old format rejects tampering and wrong or unusable keys", async () => {
  const [message] = V1_MESSAGES;
  for (const key of ["abd", "пароль"]) {
    await assertRejects(
      () => Secret.of(key).decrypt(fromBase64(message)),
      DecryptionError,
    );
  }

  const tampered = fromBase64(message);
  new Uint8Array(tampered.data)[0] ^= 1;
  await assertRejects(
    () => Secret.of(message.key).decrypt(tampered),
    DecryptionError,
  );
});

Deno.test("v2 message made by another implementation decrypts", async () => {
  assertEquals(
    await decryptOnce(V2_MESSAGE.key, fromBase64(V2_MESSAGE)),
    TEST_CLEAR_DATA,
  );
});

Deno.test("v2 rejects a change to any part of the message", async () => {
  // The key is one the old format accepts, so that its path could succeed
  const message = await encryptOnce(TEST_STRING_KEY, TEST_CLEAR_DATA);
  const parts: [name: string, part: "iv" | "data", offset: number][] = [
    ["magic", "data", 0],
    ["version", "data", 4],
    ["iterations", "data", 8],
    ["salt", "data", 9],
    ["ciphertext", "data", 25],
    ["tag", "data", message.data.byteLength - 1],
    ["iv", "iv", 0],
  ];

  for (const [name, part, offset] of parts) {
    const changed = {
      iv: message.iv.slice(0),
      data: message.data.slice(0),
    };
    new Uint8Array(changed[part])[offset] ^= 1;
    await assertRejects(
      () => decryptOnce(TEST_STRING_KEY, changed),
      DecryptionError,
      undefined,
      name,
    );
  }

  // An IV of the old length selects the old path, which must fail as well
  await assertRejects(
    () =>
      decryptOnce(TEST_STRING_KEY, {
        iv: new ArrayBuffer(16),
        data: message.data,
      }),
    DecryptionError,
  );
});

Deno.test("v2 rejects a header it must not follow", async () => {
  const withHeader = (change: (header: DataView) => void, length?: number) => {
    const message = fromBase64(V2_MESSAGE);
    change(new DataView(message.data));
    return { iv: message.iv, data: message.data.slice(0, length) };
  };
  const cases: [EncryptedData, string][] = [
    [withHeader((h) => h.setUint8(4, 3)), "version 3"],
    [withHeader((h) => h.setUint32(5, 0)), "iterations"],
    [withHeader((h) => h.setUint32(5, 5_000_001)), "iterations"],
    [withHeader((h) => h.setUint32(5, 0xffffffff)), "iterations"],
    [withHeader(() => {}, 40), "too short"],
    [withHeader(() => {}, 4), "too short"],
  ];

  for (const [message, reason] of cases) {
    const start = performance.now();
    await assertRejects(
      () => decryptOnce(V2_MESSAGE.key, message),
      DecryptionError,
      reason,
    );
    assert(performance.now() - start < 1_000);
  }
});

Deno.test("decrypt accepts views over part of a buffer", async () => {
  const view = (buffer: ArrayBuffer) => {
    const padded = new Uint8Array(buffer.byteLength + 10);
    padded.set(new Uint8Array(buffer), 5);
    return padded.subarray(5, 5 + buffer.byteLength);
  };

  for (const { key, ...rest } of [V1_MESSAGES[0], V2_MESSAGE]) {
    const message = fromBase64(rest);
    const clear = await Secret.of(key).decrypt(message);
    const fromViews = await Secret.of(key).decrypt({
      iv: view(message.iv),
      data: view(message.data),
    } as unknown as EncryptedData);
    assertEquals(fromViews, clear);
  }
});

Deno.test("decryptOnce reports every failure as a DecryptionError", async () => {
  await assertRejects(
    () => decryptOnce("wrong", fromBase64(TEST_ENCRYPTED_DATA)),
    DecryptionError,
  );
  // "short key" is not JSON
  await assertRejects(
    () => decryptOnce("abc", fromBase64(V1_MESSAGES[0])),
    DecryptionError,
  );
});
