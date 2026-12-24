import { assert, assertEquals, assertFalse, assertThrows } from "@std/assert";
import { base64 } from "./base64.ts";

const bytes = (data: string, urlMode?: boolean) => [
  ...new Uint8Array(base64.toArrayBuffer(data, urlMode)),
];

Deno.test("base64 round trips every length in both alphabets", () => {
  for (let length = 0; length < 100; length++) {
    const data = crypto.getRandomValues(new Uint8Array(length));
    for (const urlMode of [false, true]) {
      const encoded = base64.fromArrayBuffer(data, urlMode);
      assert(base64.validate(encoded, urlMode));
      assertEquals(bytes(encoded, urlMode), [...data]);
    }
  }
});

Deno.test("base64 padding is optional when decoding", () => {
  for (const urlMode of [false, true]) {
    assertEquals(bytes("YQ==", urlMode), [97]);
    assertEquals(bytes("YQ", urlMode), [97]);
    assertEquals(bytes("YWI=", urlMode), [97, 98]);
    assertEquals(bytes("YWI", urlMode), [97, 98]);
  }
});

const malformed: [string, boolean?][] = [
  ["!!!!"],
  ["_-_-"],
  ["+/+/", true],
  ["YWJj\nZGVm"],
  ["YQ==YQ=="],
  ["Y"],
  ["YWJjZ"],
  ["YWJj="],
  ["YWJj=", true],
  ["YQ="],
  ["="],
  ["==="],
  ["===="],
  ["-YWJ"],
  ["YWJ\u0141"],
];

for (const [data, urlMode] of malformed) {
  Deno.test(`base64 rejects ${JSON.stringify(data)}${urlMode ? " in url mode" : ""}`, () => {
    assertFalse(base64.validate(data, urlMode));
    assertThrows(() => base64.toArrayBuffer(data, urlMode), SyntaxError);
    assertThrows(() => base64.fromBase64(data, urlMode), SyntaxError);
  });
}

Deno.test("base64 validate accepts what can be decoded", () => {
  for (const data of ["", "YQ", "YQ==", "YWI=", "YWJj", "+/+/"]) {
    assert(base64.validate(data), data);
  }
  for (const data of ["", "YQ", "YQ==", "YWI=", "_-_-"]) {
    assert(base64.validate(data, true), data);
  }
  assertFalse(base64.validate(undefined as unknown as string));
});

Deno.test("base64 keeps a leading byte order mark", () => {
  const text = "\uFEFFabc \u{1F600}";
  assertEquals(base64.fromBase64(base64.toBase64(text)), text);
});

Deno.test("base64 decodes long input", () => {
  const data = new Uint8Array(3_000_000).fill(7);
  const decoded = new Uint8Array(base64.toArrayBuffer(base64.fromArrayBuffer(data)));
  assertEquals(decoded.length, data.length);
  assert(decoded.every((b) => b === 7));
});
