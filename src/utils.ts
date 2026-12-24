// Returns true if the value is a PromiseLike object.
export const isThenable = <T>(value: unknown): value is PromiseLike<T> => {
  return value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as { then?: unknown }).then === "function";
};
