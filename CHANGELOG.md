# Changelog

## Unreleased

### Behaviour changes

**Timeouts and cancellation**

- A timeout of `0`, a negative one or a date in the past expires at once. `NaN` and invalid dates throw.
- `wait(0)` on a lock, semaphore or signal succeeds only if it can complete immediately.
- A function given a token that is already cancelled, or a timeout that has already expired, does not run.
- `delayWithDeadline` waits only for the delay, and rejects at once if the deadline comes first. Before, it waited for the longer of the two.
- In browsers, timeout tokens are no longer cancelled by the `beforeunload` event.

**Job pools and executors**

- A cancelled job that is already running keeps its slot in the pool until it finishes. A job that never finishes keeps its slot forever.
- A cancelled job that is still queued leaves the queue at once. It no longer counts towards `maxQueueLength`, and `shutdownNow()` does not return it.
- The promises of jobs dropped by `shutdownNow()` reject with a `ShutdownError`. Before, they stayed pending.
- Sequential executors wait for a cancelled task to finish before starting the next one. A task that never finishes blocks all later ones.

**Errors**

- `Errors.isTransient` no longer treats aborts as transient. Timeouts are transient, and HTTP statuses and causes are recognised in more error shapes.

**Streams and queues**

- `fromObservable` delivers buffered items after the source completes, and before it throws the source's error. Before, they were dropped.
- `fromObservable` does not subscribe if its token is already cancelled, and unsubscribes as soon as it is cancelled.
- `fromEvent` with `once: true` ends after the event. Before, it waited forever.
- `Flowable` operators return a new publisher and leave the one they are called on unchanged.

**Encryption**

- New data uses a new format, with a key derived by PBKDF2. Old data still decrypts, but older versions of this library cannot read new data, so update readers before writers. See "Changed encryption format" in the [README](README.md#changed-encryption-format).
- `iv` is 12 bytes instead of 16.
- Every call that encrypts, or decrypts new data, derives a key. This takes about 40 ms or more, depending on the device.
- `Secret.of(key)` returns a new instance each time, and a disposed secret rejects with a `DisposedError`.
- Errors from the platform's crypto API are now reported as `EncryptionError` or `DecryptionError`.

**Value objects and collections**

- Value objects copy their input, where nested values used to be frozen in place. Class instances are rejected as input.
- `ValueMap` and `ValueSet` are no longer `instanceof Map` or `Set`, and `structuredClone` of a `ValueMap` gives `{}`.
- `ImmutableMap.forEach` and `ImmutableSet.forEach` pass the collection as the third argument, where they passed `thisArg` before. `ImmutableMap.forEach` now also uses `thisArg` as `this`.

**Encoding**

- Malformed base64, including base64 with whitespace, throws a `SyntaxError`.

### Added

- `fromEvent` accepts an `EventTarget` as its first argument.
- `fromObservable` accepts sources whose `subscribe` returns an object with an `unsubscribe()` method, as in RxJS.

### Fixed

- Timeouts no longer crash in Node.js, and timeouts longer than about 24.8 days no longer fire at once.
- Cancelling a read no longer loses the next queue item, and cancelling a wait no longer loses a `Semaphore` or `Mutex` permit.
- `List` methods with an empty result return an empty list instead of `[0]`.
- Reading from a `Buffer`, or a bounded async queue, no longer gets slower as it holds more items.
- `Secret.generateKey()` and `chance.string()` pick every letter and digit equally often. Before, `A` to `H` were more likely.
