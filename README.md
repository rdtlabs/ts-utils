# @rdtlabs/ts-utils

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=rdtlabs_ts-utils&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=rdtlabs_ts-utils)

A TypeScript utility library providing async primitives, cancellation patterns, buffers, and crypto helpers. Published on JSR for Deno, Node.js, browsers and other modern runtimes. Runtime behavior changes are listed in the [changelog](https://github.com/rdtlabs/ts-utils/blob/main/CHANGELOG.md).

## Installation

### Deno

```bash
deno add jsr:@rdtlabs/ts-utils
```

Or import directly:

```typescript
import { Mutex } from "jsr:@rdtlabs/ts-utils/async";
```

### npm
```bash
npx jsr add @rdtlabs/ts-utils
```

### pnpm
```bash
pnpm i jsr:@rdtlabs/ts-utils
```

### Yarn
```bash
yarn add jsr:@rdtlabs/ts-utils
```

### Bun
```bash
bunx jsr add @rdtlabs/ts-utils
```

## Modules

### `/async` - Async Coordination Primitives

Concurrency patterns inspired by Go, Java, and C#:

- **Synchronization**: `Mutex`, `Semaphore`, `WaitGroup`, `Signal`
- **Task Execution**: `WorkerPool`, `JobPool`, `executor`, `executors`
- **Reactive Streams**: `Flowable`, `FlowProcessor`, `FlowPublisher`
- **Promise Utilities**: `Task`, `Deferred`, `Promises`, `delay`
- **Adapters**: `fromEvent`, `fromObservable`, `fromAsyncIterable`, `fromIterableLike`
- **Queues**: Async queue implementations

```typescript
import { Mutex } from "@rdtlabs/ts-utils/async";

const mutex = new Mutex();
await mutex.lock();
try {
  // critical section
} finally {
  mutex.unlock();
}
```

`fromEvent` takes the event target first. Without a target it listens on the global object, which only works where that is an event target, so not in Node.js:

```typescript
import { fromEvent } from "@rdtlabs/ts-utils/async";

const target = new EventTarget();
const events = fromEvent(target, "ping", { once: true });
target.dispatchEvent(new Event("ping"));

for await (const event of events) {
  console.log(event.type); // "ping"
}
```

### `/cancellation` - Cancellation Tokens

C#-inspired cancellation pattern for async operations:

- `Cancellable` - Creates tokens and controllers, and runs operations with cancellation
- `CancellationToken` - Token type with states: `active`, `cancelled`, `none`
- `CancellationController` - Controller type, holds a token and cancels it
- `CancellationError` - Error thrown when operations are cancelled
- `cancellablePromise`, `cancellableIterable` - Wrap operations with cancellation support

```typescript
import { Cancellable } from "@rdtlabs/ts-utils/cancellation";

const controller = Cancellable.create();
const token = controller.token;

// Register a callback
token.register(() => console.log("Cancelled!"));

// Convert to AbortSignal for fetch, etc.
const signal = token.toAbortSignal();

// Cancel the token
controller.cancel();
```

### `/buffer` - Buffer Strategies

Buffers for adapting unbounded push to pull-based iteration:

- `Buffer` - Standard buffer implementation, keeps all values unless given a capacity
- `RingBuffer` - Buffer with a required capacity of at most 1024
- `BufferStrategy` - Controls what happens when the buffer is full: `"drop"` discards the new value, `"latest"` discards the oldest one, and `"fixed"` (the default) throws an error

```typescript
import { RingBuffer } from "@rdtlabs/ts-utils/buffer";

const buffer = new RingBuffer<number>(2, "latest");
buffer.write(1);
buffer.write(2);
buffer.write(3); // full, so 1 is discarded
const value = buffer.read(); // 2
```

### `/crypto` - Encryption Helpers

Simplified encryption/decryption using Web Crypto API:

- `Secret` - Manage encryption with password/secret
- `encryptOnce`, `decryptOnce` - One-shot encryption/decryption

```typescript
import { Secret } from "@rdtlabs/ts-utils/crypto";

const secret = Secret.of("my-password");
const encrypted = await secret.encrypt("sensitive data");
const decrypted = await secret.decryptAsString(encrypted);
```

#### Changed encryption format

New data is encrypted with a key derived from the password by PBKDF2-HMAC-SHA256 (600,000 iterations, random salt). Before, the password itself was the key, repeated or cut to 32 characters, so data encrypted with `"abcabc"` could be decrypted with `"abc"`.

- **Old data still decrypts**, with the same calls. It keeps the weakness above until it is encrypted again.
- **Older versions of this library cannot decrypt new data.** Update everything that reads the data before anything that writes it.
- **Storage:** the result still has only `iv` and `data`. `iv` is now 12 bytes instead of 16, and `data` is 25 bytes longer than before.
- **Cost:** every encrypt and decrypt call derives a key, which takes tens of milliseconds or more, depending on the device. Decrypting old data does not.

To migrate, decrypt the old data and encrypt it again:

```typescript
import { type EncryptedData, Secret } from "@rdtlabs/ts-utils/crypto";

async function migrate(old: EncryptedData): Promise<EncryptedData> {
  const secret = Secret.of("my-password");
  return await secret.encrypt(await secret.decrypt(old));
}
```

### `/encoding` - Encoding Utilities

Base64 and hex encoding/decoding:

- `base64` - Converts bytes and strings to and from base64 or base64url
- `encode`, `decode` - Convert bytes to and from hex, which is also held as (ASCII) bytes

```typescript
import { base64, decode, encode } from "@rdtlabs/ts-utils/encoding";

const encoded = base64.fromArrayBuffer(new Uint8Array([1, 2, 3])); // "AQID"
const decoded = new Uint8Array(base64.toArrayBuffer(encoded));

const hex = encode(new Uint8Array([1, 171]));
console.log(new TextDecoder().decode(hex)); // "01ab"
const bytes = decode(hex);
```

### `/errors` - Error Utilities

Utilities for detecting and handling transient errors:

```typescript
import { Errors } from "@rdtlabs/ts-utils/errors";

async function fetchWithRetry(url: string): Promise<Response> {
  try {
    return await fetch(url);
  } catch (error) {
    if (Errors.isTransient(error)) {
      return await fetch(url);
    }
    throw error;
  }
}
```

### `/collections` - Immutable Collections

Persistent, immutable `Set` and `Map` implementations with a builder pattern. All mutation operations return new instances, leaving the original unchanged.

- `ImmutableSet<T>` - Immutable set with `add`, `delete`, `map`, `filter`, `intersect`, and ES2024 set operations
- `ImmutableMap<K, V>` - Immutable map with `set`, `delete`, `merge`, `map`, `filter`
- Builder pattern for efficient batch construction

```typescript
import { ImmutableSet, ImmutableMap } from "@rdtlabs/ts-utils/collections";

const set = ImmutableSet.of([1, 2, 3]);
const withFour = set.add(4);       // new set: {1, 2, 3, 4}
console.log(set.size);             // 3 (original unchanged)

const map = ImmutableMap.builder<string, number>()
  .set("a", 1)
  .set("b", 2)
  .build();
const updated = map.set("c", 3);   // new map with entry added
```

### `/value` - Value Objects

Immutable, branded value objects inspired by DDD. Enforces a max 3-level nesting hierarchy: `CompositeValueObject` → `ValueObject` → `ValuePrimitive`. Exported as `VO` for convenience.

- `VO.object(props)` - Create a flat value object (primitives only)
- `VO.composite(props)` - Create a composite containing flat value objects
- `VO.map(entries)` / `VO.set(items)` - Branded immutable collections of value objects
- `VO.parseObject(json)` / `VO.parseComposite(json)` - Parse from JSON
- `VO.isValueObject()`, `VO.isFlat()`, `VO.isComposite()` - Type guards
- `Branded<T, B>` - Nominal typing for primitives

```typescript
import { VO } from "@rdtlabs/ts-utils/value";
import type { ValueObject, CompositeValueObject, Branded } from "@rdtlabs/ts-utils/value";

type UserId = Branded<string, "UserId">;

type Address = ValueObject<{
  street: string;
  city: string;
  zip: string;
}>;

type Person = CompositeValueObject<{
  name: string;
  address: Address;
  pastAddresses: readonly Address[];
}>;

const id = "u-1" as UserId;
const address: Address = VO.object({ street: "123 Main", city: "Springfield", zip: "62704" });
const person: Person = VO.composite({ name: "Alice", address, pastAddresses: [] });
```

## Development

### Prerequisites

- [Deno](https://deno.land/) runtime

### Commands

```bash
# Run tests
deno test src/

# Run a single test file
deno test src/path/to/file.test.ts

# Lint
deno lint

# Format
deno fmt

# Type check
deno check
```

## License

MIT License - see [LICENSE](LICENSE) for details.
