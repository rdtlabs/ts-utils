// =============================================================================
// Value Object runtime — brands, guards, and factories
//
// Brands are kept in a module-scoped WeakMap, not on the objects, so that they
// can be neither copied, forged nor inherited. All external access goes through
// the exported guards.
// =============================================================================

import type {
  AnyBrandedValue,
  AnyValueObject,
  FlatBranded,
  ValueObjectKind,
} from "./types.ts";

import { ImmutableMap } from "../collections/ImmutableMap.ts";
import { ImmutableSet } from "../collections/ImmutableSet.ts";

const brands = new WeakMap<object, ValueObjectKind>();

// -----------------------------------------------------------------------------
// Exported guards
// -----------------------------------------------------------------------------

/** Returns true if the object is a branded value object (flat or composite). */
export function isValueObject(obj: unknown): obj is AnyValueObject {
  const kind = readBrand(obj);
  return kind === "flat" || kind === "composite";
}

/** Returns true if the object is any branded value type (including map/set). */
export function isBrandedValue(obj: unknown): obj is AnyBrandedValue {
  return readBrand(obj) !== undefined;
}

/** Returns the brand kind of a branded value, or undefined if not branded. */
export function getValueKind(obj: object): ValueObjectKind | undefined {
  return readBrand(obj);
}

/** Returns true if the object is a flat (primitive-only) value object. */
export function isFlatValueObject(obj: unknown): boolean {
  return readBrand(obj) === "flat";
}

/** Returns true if the object is a composite value object. */
export function isCompositeValueObject(obj: unknown): boolean {
  return readBrand(obj) === "composite";
}

// -----------------------------------------------------------------------------
// Factory functions — the ONLY way to create branded value objects
// -----------------------------------------------------------------------------

import type {
  CompositeValueObject,
  ValidCompositeProps,
  ValidFlatProps,
  ValueMap,
  ValueObject,
  ValuePrimitive,
  ValueSet,
} from "./types.ts";

/**
 * Creates an immutable, branded flat ValueObject from the given properties.
 * All properties must be primitives or readonly arrays of primitives.
 * The returned object is a deeply frozen, branded copy; `props` is left alone.
 *
 * Dates are copied too, but JavaScript cannot freeze the time inside a Date, so
 * do not call its setters. Store a timestamp or ISO string if that is a concern.
 * @throws {TypeError} If `props` is not a plain object or has an invalid property.
 */
export function createValueObject<T extends ValidFlatProps<T>>(
  props: T,
): ValueObject<T> {
  return copyProps(props, "flat", copyFlatProp) as ValueObject<T>;
}

/**
 * Creates an immutable, branded CompositeValueObject from the given properties.
 * Properties can be primitives, flat ValueObjects (auto-materialized if plain),
 * ValueMaps, ValueSets (auto-materialized from maps and sets), or readonly
 * arrays of primitives and flat ValueObjects.
 * The returned object is a deeply frozen copy; `props` is left alone. Nested
 * values that are already branded are used as they are. For Dates, see
 * {@linkcode createValueObject}.
 * @throws {TypeError} If `props` is not a plain object or has an invalid property.
 */
export function createCompositeValueObject<T extends ValidCompositeProps<T>>(
  props: T,
): CompositeValueObject<T> {
  return copyProps(
    props,
    "composite",
    copyCompositeProp,
  ) as CompositeValueObject<T>;
}

/**
 * Creates an immutable, branded ValueMap from an iterable of entries.
 * Values that are plain objects are auto-materialized as flat ValueObjects.
 * Date keys are copied, and are looked up by their time.
 */
export function createValueMap<
  K extends ValuePrimitive,
  V extends FlatBranded,
>(
  entries: Iterable<[K, V]>,
): ValueMap<K, V> {
  if (readBrand(entries) === "map") {
    return entries as unknown as ValueMap<K, V>;
  }

  // Maps compare Dates by identity, which would be useless for copied keys
  const dateKeys = new Map<number, Date>();
  const findKey = (key: unknown) =>
    key instanceof Date ? dateKeys.get(key.getTime()) : key;

  const data = new Map<unknown, unknown>();
  for (const [key, value] of entries) {
    if (!isPrimitiveOrDate(key)) {
      throw new TypeError(
        `ValueMap key must be a primitive, got: ${typeof key}`,
      );
    }
    if (key instanceof Date && !dateKeys.has(key.getTime())) {
      dateKeys.set(key.getTime(), copyDate(key));
    }
    data.set(findKey(key), copyItem(value, "ValueMap value"));
  }

  const map = ImmutableMap.of(data);
  const { get, has } = map;
  return sealCollection(map, "map", {
    get: (key: unknown) => get.call(map, findKey(key)),
    has: (key: unknown) =>
      !(key instanceof Date && !dateKeys.has(key.getTime())) &&
      has.call(map, findKey(key)),
    set: () => throwFrozen("ValueMap"),
    delete: () => throwFrozen("ValueMap"),
    clear: () => throwFrozen("ValueMap"),
  }) as unknown as ValueMap<K, V>;
}

/**
 * Creates an immutable, branded ValueSet from an iterable of values.
 * Values that are plain objects are auto-materialized as flat ValueObjects.
 */
export function createValueSet<
  V extends FlatBranded,
>(
  items: Iterable<V>,
): ValueSet<V> {
  if (readBrand(items) === "set") {
    return items as unknown as ValueSet<V>;
  }

  const data = new Set<unknown>();
  for (const item of items) {
    data.add(copyItem(item, "ValueSet value"));
  }

  return sealCollection(ImmutableSet.of(data), "set", {
    add: () => throwFrozen("ValueSet"),
    delete: () => throwFrozen("ValueSet"),
    clear: () => throwFrozen("ValueSet"),
  }) as unknown as ValueSet<V>;
}

/**
 * Parses a JSON string and materializes it as a flat ValueObject.
 * The type parameter T is user-asserted (same semantics as JSON.parse).
 * Runtime validation ensures the shape is correct.
 */
export function valueObjectFromJSON<T extends ValidFlatProps<T>>(
  json: string,
): ValueObject<T> {
  // deno-lint-ignore no-explicit-any
  return createValueObject(JSON.parse(json) as any) as unknown as ValueObject<
    T
  >;
}

/**
 * Parses a JSON string and materializes it as a CompositeValueObject.
 * Nested plain objects are auto-materialized as flat ValueObjects at runtime.
 * The type parameter T is user-asserted (same semantics as JSON.parse).
 * Defaults to `any` when no type parameter is provided.
 */
export function compositeValueObjectFromJSON<
  // deno-lint-ignore no-explicit-any
  T extends ValidCompositeProps<T> = any,
>(
  json: string,
): CompositeValueObject<T> {
  return createCompositeValueObject<T>(JSON.parse(json));
}

// -----------------------------------------------------------------------------
// Deep structural equality
// -----------------------------------------------------------------------------

/**
 * Compares two branded value objects (or any values within the value-object
 * hierarchy) for deep structural equality. Returns `false` if either argument
 * is not a branded value type.
 *
 * Numbers compare as in a Map: `NaN` equals itself, and `0` equals `-0`. The
 * order of properties, map entries and set members does not matter.
 */
export function valueEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!isBrandedValue(a) || !isBrandedValue(b)) return false;
  return deepEquals(a, b);
}

function deepEquals(a: unknown, b: unknown): boolean {
  if (a === b || (Number.isNaN(a) && Number.isNaN(b))) return true;
  if (a === null || a === undefined || b === null || b === undefined) {
    return false;
  }

  if (typeof a !== "object" || typeof b !== "object") return false;

  // Date
  if (a instanceof Date && b instanceof Date) {
    return deepEquals(a.getTime(), b.getTime());
  }
  if (a instanceof Date || b instanceof Date) return false;

  // Array
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEquals(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) return false;

  if (a instanceof ImmutableMap && b instanceof ImmutableMap) {
    if (a.size !== b.size) return false;
    for (const [key, val] of a) {
      if (!b.has(key)) return false;
      if (!deepEquals(val, b.get(key))) return false;
    }
    return true;
  }
  if (a instanceof ImmutableMap || b instanceof ImmutableMap) return false;

  if (a instanceof ImmutableSet && b instanceof ImmutableSet) {
    return a.size === b.size && haveEqualMembers(a, b);
  }
  if (a instanceof ImmutableSet || b instanceof ImmutableSet) return false;

  // Plain object / value object
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;

  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (
      !deepEquals(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
      )
    ) {
      return false;
    }
  }

  return true;
}

/** Pairs each member of `a` with a different, equal member of `b`. */
function haveEqualMembers(a: Iterable<unknown>, b: Iterable<unknown>): boolean {
  const candidates = new Map<string, unknown[]>();
  for (const item of b) {
    const key = fingerprint(item);
    const group = candidates.get(key);
    if (group) {
      group.push(item);
    } else {
      candidates.set(key, [item]);
    }
  }

  for (const item of a) {
    const group = candidates.get(fingerprint(item)) ?? [];
    const index = group.findIndex((other) => deepEquals(item, other));
    if (index === -1) return false;
    group.splice(index, 1);
  }
  return true;
}

/**
 * Equal values have equal fingerprints. Different values may share one, so this
 * only narrows down which members of a set need comparing.
 */
function fingerprint(value: unknown): string {
  if (typeof value !== "object" || value === null) {
    return `${typeof value}:${String(value)}`;
  }
  if (value instanceof Date) return `date:${value.getTime()}`;
  if (Array.isArray(value)) return `[${value.map(fingerprint).join()}]`;
  if (value instanceof ImmutableMap || value instanceof ImmutableSet) {
    return `size:${value.size}`;
  }

  const props = value as Record<string, unknown>;
  return Object.keys(props).sort()
    .map((key) => `${key}=${fingerprint(props[key])}`).join();
}

// -----------------------------------------------------------------------------
// Internal helpers (not exported)
// -----------------------------------------------------------------------------

function brandAndFreeze<T extends object>(obj: T, kind: ValueObjectKind): T {
  brands.set(obj, kind);
  return Object.freeze(obj);
}

function readBrand(obj: unknown): ValueObjectKind | undefined {
  return brands.get(obj as object);
}

function isPrimitive(value: unknown): boolean {
  if (value === null) return true;
  const t = typeof value;
  return t === "string" || t === "number" || t === "boolean" || t === "bigint";
}

function isPrimitiveOrDate(value: unknown): boolean {
  return isPrimitive(value) || value instanceof Date;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  // The second check also accepts plain objects from another realm
  return proto === null || Object.getPrototypeOf(proto) === null;
}

function describe(value: unknown): string {
  if (value === null) return "null";
  return typeof value === "object"
    ? value.constructor?.name ?? "object"
    : typeof value;
}

function throwFrozen(kind: string): never {
  throw new TypeError(`Cannot modify a frozen ${kind}`);
}

/**
 * Shadows methods of an immutable collection, whose data is private and so
 * cannot be changed through `Map.prototype` or `Set.prototype` either.
 */
function sealCollection<
  T extends {
    forEach(callback: (value: unknown, key: unknown) => void): void;
  },
>(
  collection: T,
  kind: ValueObjectKind,
  methods: Record<string, unknown>,
): T {
  const { forEach } = collection;
  methods.forEach = (callback: (...args: unknown[]) => void, self?: unknown) =>
    forEach.call(
      collection,
      (value, key) => callback.call(self, value, key, collection),
    );

  for (const [name, value] of Object.entries(methods)) {
    Object.defineProperty(collection, name, { value });
  }
  return brandAndFreeze(collection, kind);
}

// -----------------------------------------------------------------------------
// Copy helpers — input is validated and copied, never changed or shared
// -----------------------------------------------------------------------------

function copyProps(
  props: unknown,
  kind: "flat" | "composite",
  copyProp: (value: unknown, key: string) => unknown,
): object {
  if (!isPlainObject(props)) {
    throw new TypeError(
      `Value object must be created from a plain object, got: ${
        describe(props)
      }`,
    );
  }

  const copy: Record<PropertyKey, unknown> = { ...props };
  for (const key of Reflect.ownKeys(copy)) {
    copy[key] = copyProp(copy[key], String(key));
  }
  return brandAndFreeze(copy, kind);
}

function copyDate(date: Date): Date {
  return Object.freeze(new Date(date.getTime()));
}

function copyFlatProp(value: unknown, key: string): unknown {
  if (value === undefined || isPrimitive(value)) return value;
  if (value instanceof Date) return copyDate(value);
  if (Array.isArray(value)) {
    return Object.freeze(Array.from(value, (item) => {
      if (!isPrimitiveOrDate(item)) {
        throw new TypeError(
          `ValueObject property "${key}" contains a non-primitive array element: ${
            describe(item)
          }`,
        );
      }
      return item instanceof Date ? copyDate(item) : item;
    }));
  }

  throw new TypeError(
    `ValueObject property "${key}" must be a primitive or readonly primitive array, got: ${
      describe(value)
    }`,
  );
}

function copyCompositeProp(value: unknown, key: string): unknown {
  const label = `CompositeValueObject property "${key}"`;
  if (Array.isArray(value)) {
    return Object.freeze(
      Array.from(value, (item, i) => copyItem(item, `${label}[${i}]`)),
    );
  }
  if (readBrand(value) === undefined) {
    if (value instanceof Map || value instanceof ImmutableMap) {
      return createValueMap(value);
    }
    if (value instanceof Set || value instanceof ImmutableSet) {
      return createValueSet(value);
    }
  }
  return copyItem(value, label);
}

/** Copies a primitive, or turns a plain object into a flat value object. */
function copyItem(value: unknown, label: string): unknown {
  if (value === undefined || isPrimitive(value)) return value;
  if (value instanceof Date) return copyDate(value);
  if (readBrand(value) !== undefined) return value;
  if (isPlainObject(value)) return copyProps(value, "flat", copyFlatProp);

  throw new TypeError(`${label} has an invalid type: ${describe(value)}`);
}
