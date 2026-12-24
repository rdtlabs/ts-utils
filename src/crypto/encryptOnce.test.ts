import { assertEquals, assertNotEquals, assertRejects } from "@std/assert";
import { encryptOnce } from "./encryptOnce.ts";
import { TEST_CLEAR_DATA, TEST_STRING_KEY } from "./_utils.test.ts";
import { decryptOnce } from "./decryptOnce.ts";
import { DecryptionError } from "./types.ts";

Deno.test("encryptOnce test", async () => {
  const enc = await encryptOnce(TEST_STRING_KEY, TEST_CLEAR_DATA);

  const clearText = await decryptOnce<typeof TEST_CLEAR_DATA>(
    TEST_STRING_KEY, enc
  );

  assertEquals(clearText.value, TEST_CLEAR_DATA.value);
});

Deno.test("encryptOnce writes v2 with a new salt and IV each time", async () => {
  const [a, b] = await Promise.all([
    encryptOnce("abc", TEST_CLEAR_DATA),
    encryptOnce("abc", TEST_CLEAR_DATA),
  ]);

  for (const { iv, data } of [a, b]) {
    const header = new DataView(data);
    assertEquals(iv.byteLength, 12);
    assertEquals(new TextDecoder().decode(data.slice(0, 4)), "TSUE");
    assertEquals(header.getUint8(4), 2);
    assertEquals(header.getUint32(5), 600_000);
  }
  assertNotEquals(new Uint8Array(a.iv), new Uint8Array(b.iv));
  assertNotEquals(
    new Uint8Array(a.data, 9, 16),
    new Uint8Array(b.data, 9, 16),
  );
});

Deno.test("encryptOnce does not treat related keys as equal", async () => {
  const long = "x".repeat(32);
  for (
    const [key, other] of [
      ["abcabc", "abc"],
      ["abc", "abcabc"],
      [long + "ONE", long + "TWO"],
      [long + "ONE", long],
    ]
  ) {
    const enc = await encryptOnce(key, TEST_CLEAR_DATA);
    assertEquals(await decryptOnce(key, enc), TEST_CLEAR_DATA);
    await assertRejects(() => decryptOnce(other, enc), DecryptionError);
  }
});
