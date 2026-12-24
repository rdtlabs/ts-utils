# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

@rdtlabs/ts-utils is a TypeScript utility library providing async primitives, cancellation patterns, buffers, and crypto helpers. It is published on JSR for Deno, Node.js, browsers and other modern runtimes, so shipped source must not use Deno globals.

## Development Commands

```bash
# Run all tests
deno test src/

# Run a single test file
deno test src/path/to/file.test.ts

# Lint
deno lint

# Format
deno fmt

# Type check
deno check

# Type check the shipped source without Deno types
deno check --config deno.neutral.jsonc src/

# Smoke test in Node.js
node scripts/node-smoke.mjs
```

## Architecture

### Module Structure

The library is organized into submodules, each exported via `deno.jsonc`:

- **`/async`** - Async coordination primitives (Go/Java/C# inspired)
- **`/buffer`** - Buffer strategies for push-to-pull adaptation
- **`/cancellation`** - C#-style cancellation token pattern
- **`/crypto`** - Web Crypto API encryption helpers
- **`/encoding`** - Base64 and hex encoding utilities
- **`/errors`** - Transient error detection utilities
- **`/value`** - Immutable value objects
- **`/collections`** - `ImmutableMap` and `ImmutableSet`
- **Root export** - Common utilities (objects, strings, deadline, Queue, List, Maybe, etc.)

### Key Patterns

**Flowable System** (`src/async/flowable/`): A reactive streams implementation with:
- `FlowPublisher<T>` - Source of async values with chainable operators (filter, map, compose, peek, etc.)
- `FlowProcessor<S,T>` - Transform pipeline that connects to publishers
- Built on `Pipeable` abstraction (`src/async/pipeable/`) for composable transformations

**Cancellation Pattern** (`src/cancellation/`): Modeled after C# CancellationToken:
- `CancellationToken` - Token with states: active, cancelled, none
- `Cancellable` - Creates tokens and controllers, e.g. `Cancellable.create()`, `Cancellable.timeout()`
- `CancellationController` - Holds a token and cancels it
- Integrates with AbortSignal via `toAbortSignal()`
- Use `cancellablePromise`/`cancellableIterable` to wrap operations

**Buffer Strategies** (`src/buffer/`): Adapts unbounded push sources to pull-based iteration:
- `BufferStrategy` controls overflow: `"drop"` (discard the new value), `"latest"` (discard the oldest), `"fixed"` (throw)
- `Buffer` without a capacity keeps all values
- Used internally by `fromEvent`, `fromObservable`, etc.

**Async Primitives** (`src/async/`):
- Synchronization: `Mutex`, `Semaphore`, `WaitGroup`, `Signal`
- Task execution: `WorkerPool`, `JobPool`, `executor`, `executors`
- Adapters: `fromEvent`, `fromObservable`, `fromAsyncIterable`, `fromIterableLike`
