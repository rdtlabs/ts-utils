// Public API — types from types.ts, runtime from value.ts.
// The brands are private to value.ts.

export type {
  AnyBrandedValue,
  AnyValueObject,
  Branded,
  CompositeValueObject,
  FlatBranded,
  ValidCompositeProps,
  ValidFlatProps,
  VALUE_OBJECT_BRAND,
  ValueMap,
  ValueObject,
  ValueObjectKind,
  ValuePrimitive,
  ValueSet,
} from "./types.ts";

export { ValueObject as VO } from "./types.ts";
