import { assert, assertFalse } from "@std/assert";
import { RetryableError, NonRetryableError } from "./error.types.ts";
import { Errors } from "./errors.ts";
import { CancellationError } from "../cancellation/CancellationError.ts";

const isTransientError = Errors.isTransient;
const getErrorForHttpCode = Errors.getErrorForHttpCode;

Deno.test("isTransientError test", () => {
  assertFalse(isTransientError(new Error("test")));
  assert(isTransientError(429));
  assert(isTransientError("429"));
  assert(isTransientError(500));
  assert(isTransientError(503));
  assert(isTransientError(504));
  assert(!isTransientError(509));
  assert(isTransientError("ECONNRESET"));
  assert(isTransientError("ECONNREFUSED"));
  assert(isTransientError("ECONNABORTED"));
  assert(isTransientError("ETIMEDOUT"));
  assert(isTransientError(new RetryableError("test")));
  assert(!isTransientError(new NonRetryableError("test")));
  assert(!isTransientError(getErrorForHttpCode(400)));
  assert(isTransientError(getErrorForHttpCode(429)));
});

Deno.test("isTransientError code test", () => {
  assert(isTransientError(429));
  assert(isTransientError("429"));
  assert(isTransientError(500));
  assert(isTransientError(503));
  assert(isTransientError(504));
  assert(!isTransientError(509));
});

Deno.test("isTransientError legacy/string errors test", () => {
  assert(isTransientError("ECONNRESET"));
  assert(isTransientError("ECONNREFUSED"));
  assert(isTransientError("ECONNABORTED"));
  assert(isTransientError("ETIMEDOUT"));
});

Deno.test("isTransientError http error test", () => {
  assertFalse(isTransientError(getErrorForHttpCode(400)));
  assert(isTransientError(getErrorForHttpCode(429)));
});

Deno.test("isTransientError RetryableError test", () => {
  assert(isTransientError(new RetryableError("test")));
  assert(isTransientError(getErrorForHttpCode(429)));
});

Deno.test("isTransientError NonRetryableError test", () => {
  assertFalse(isTransientError(new NonRetryableError("test")));
  assertFalse(isTransientError(getErrorForHttpCode(400)));
});

Deno.test("isTransientError opaque error test", () => {
  assertFalse(isTransientError(new Error("test")));
});

const withProps = (error: Error, props: Record<string, unknown>) =>
  Object.defineProperties(error, Object.fromEntries(
    Object.entries(props).map(([key, value]) => [key, { value }]),
  ));
const withCode = (code: unknown) => withProps(new Error("failed"), { code });
const fetchFailed = (cause?: unknown) => new TypeError("fetch failed", { cause });

const transientErrors: Record<string, unknown> = {
  "AbortSignal.timeout": new DOMException("The signal has timed out", "TimeoutError"),
  "Bun connection refused": withCode("ConnectionRefused"),
  "Chrome fetch": new TypeError("Failed to fetch"),
  "Firefox fetch": new TypeError("NetworkError when attempting to fetch resource."),
  "Safari fetch": new TypeError("Load failed"),
  "Node fetch without a cause": fetchFailed(),
  "Node fetch, refused": fetchFailed(withCode("ECONNREFUSED")),
  "Node fetch, connect timeout": fetchFailed(withCode("UND_ERR_CONNECT_TIMEOUT")),
  "Node fetch, headers timeout": fetchFailed(withCode("UND_ERR_HEADERS_TIMEOUT")),
  "undici socket": withCode("UND_ERR_SOCKET"),
  "axios 503": withProps(withCode("ERR_BAD_RESPONSE"), { response: { status: 503 } }),
  "axios 429": withProps(withCode("ERR_BAD_REQUEST"), { response: { status: 429 } }),
  "status": withProps(new Error(), { status: 503 }),
  "statusCode": withProps(new Error(), { statusCode: 503 }),
  "numeric code": withCode(503),
  "Response": new Response(null, { status: 503 }),
  "cause": new Error("wrapped", { cause: withCode("ECONNRESET") }),
  "status that is not an HTTP status": withProps(
    new Error("wrapped", { cause: withCode("ECONNRESET") }),
    { status: "error" },
  ),
  "explicit flag on an abort": withProps(new DOMException("", "AbortError"), { isRetryable: true }),
};

const permanentErrors: Record<string, unknown> = {
  "abort": new DOMException("aborted", "AbortError"),
  "abort that is not a DOMException": withProps(withCode("ABORT_ERR"), { name: "AbortError" }),
  "cancellation": new CancellationError(undefined, withCode("ECONNRESET")),
  "Node fetch, bad certificate": fetchFailed(withCode("CERT_HAS_EXPIRED")),
  "Node fetch, aborted": fetchFailed(new DOMException("aborted", "AbortError")),
  "axios 404": withProps(withCode("ERR_BAD_REQUEST"), { response: { status: 404 } }),
  "Response 404": new Response(null, { status: 404 }),
  "Response 200": new Response(null, { status: 200 }),
  "status decides before the cause": withProps(
    new Error("wrapped", { cause: withCode("ECONNRESET") }),
    { status: 400 },
  ),
  "explicit flag": withProps(fetchFailed(), { isRetryable: false }),
  "number prefix": "500ms",
  "number prefix with text": "503 widgets",
  "unrelated TypeError": new TypeError("x is not a function"),
};

for (const [name, error] of Object.entries(transientErrors)) {
  Deno.test(`isTransientError is true: ${name}`, () => assert(isTransientError(error)));
}

for (const [name, error] of Object.entries(permanentErrors)) {
  Deno.test(`isTransientError is false: ${name}`, () => assertFalse(isTransientError(error)));
}

Deno.test("isTransientError copes with a circular cause", () => {
  const error = new Error("circular");
  error.cause = error;
  assertFalse(isTransientError(error));
});
