/**
 * This module contains buffer for use with push/pull semantics. These buffers are used in async
 * utilities that allow adapting unbounded push to more of an imperative pull async iterators, such
 * as `fromEvent`, `fromObservable`, etc. The buffers are used to store events/values until they
 * are consumed. A `BufferStrategy` says what happens to a value written to a full buffer: "drop"
 * discards it, "latest" discards the oldest value instead, and "fixed" throws an error. A function
 * can choose one of these per value. A `Buffer` without a capacity keeps all values.
 * @module buffer
 */

export * from "./BufferLike.ts";
export { Buffer } from "./Buffer.ts";
export { RingBuffer } from "./RingBuffer.ts";
